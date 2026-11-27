import "server-only";
import { Item } from "@/lib/models";

/* ==========================================================================
   AUTOMATIC FOLDERS (year / month / Docs)

   - Created once per user, never twice (in-process lock + merge of any
     duplicate that still slips through).
   - They have NO Public / Private setting. Only the files and folders
     inside them do.
   - Other people's automatic folders are never listed next to yours.
     Instead, the files other people made public are shown INSIDE your own
     matching folder (same year / month / Docs).
   ========================================================================== */
export const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const monthFolderName = (index: number) =>
  `${String(index + 1).padStart(2, "0")} - ${MONTHS[index]}`;

export const isYearName = (name: unknown) => /^\d{4}$/.test(String(name || ""));
export const isMonthName = (name: unknown) =>
  new RegExp(`^(0[1-9]|1[0-2]) - (${MONTHS.join("|")})$`).test(String(name || ""));
export const isDocsName = (name: unknown) => String(name || "") === "Docs";

/** Root-level automatic folder name: 2026, 2027, Docs ... */
export const isRootSystemName = (name: unknown) => isYearName(name) || isDocsName(name);

/**
 * True when the folder belongs to the automatic structure.
 * `parent` is the already loaded parent folder (or null at the root).
 * Works for folders created before the `system` flag existed.
 */
export function isSystemFolder(item: any, parent: any | null) {
  if (!item || item.type !== "folder") return false;
  if (item.system === true) return true;
  if (!item.parent) return isRootSystemName(item.name);
  return isMonthName(item.name) && Boolean(parent && !parent.parent && isYearName(parent.name));
}

export async function isSystemItem(item: any) {
  if (!item || item.type !== "folder") return false;
  if (item.system === true || !item.parent) return isSystemFolder(item, null);
  const parent: any = await Item.findById(item.parent).select("name parent").lean();
  return isSystemFolder(item, parent);
}

// One run at a time per user and name (survives dev hot reloads).
const g = globalThis as any;
const locks: Map<string, Promise<any>> = (g.__eduoneFolderLocks ||= new Map());

async function withLock<T>(key: string, job: () => Promise<T>): Promise<T> {
  while (locks.has(key)) {
    try { await locks.get(key); } catch { /* previous job failed, continue */ }
  }
  const run = job().finally(() => locks.delete(key));
  locks.set(key, run);
  return run;
}

/** Moves everything from the duplicate folders into `keep`, then deletes them. */
async function mergeInto(keep: any, duplicates: any[]) {
  for (const dup of duplicates) {
    await Item.updateMany({ parent: dup._id }, { $set: { parent: keep._id } });
    await Item.deleteOne({ _id: dup._id });
  }
  // Month folders that were inside the merged year folders may now repeat.
  if (isYearName(keep.name)) await consolidateChildren(String(keep.owner), String(keep._id));
}

async function liveFolders(owner: string, parent: string | null, name: string) {
  return Item.find({ owner, parent, type: "folder", name, trashed: false })
    .sort({ _id: 1 })
    .select("_id name owner parent org system trashed")
    .lean();
}

async function consolidateChildren(owner: string, parent: string) {
  const months: any[] = await Item.find({ owner, parent, type: "folder", trashed: false })
    .sort({ _id: 1 })
    .select("_id name owner parent")
    .lean();

  const seen = new Map<string, any>();
  const extras = new Map<string, any[]>();

  for (const folder of months) {
    if (!isMonthName(folder.name)) continue;
    const first = seen.get(folder.name);
    if (!first) { seen.set(folder.name, folder); continue; }
    extras.set(folder.name, [...(extras.get(folder.name) || []), folder]);
  }

  for (const [name, list] of extras) await mergeInto(seen.get(name), list);
}

/**
 * Finds / creates one live folder. Returns null only when `respectTrash` is
 * true and the user deliberately moved that folder to Trash.
 */
export function ensureFolder(
  owner: string,
  parent: string | null,
  name: string,
  respectTrash = true,
): Promise<any | null> {
  return withLock(`${owner}:${parent || "root"}:${name}`, async () => {
    const live = await liveFolders(owner, parent, name);

    if (live.length) {
      if (live.length > 1) await mergeInto(live[0], live.slice(1));
      return live[0];
    }

    if (respectTrash) {
      const trashed = await Item.exists({ owner, parent, type: "folder", name, trashed: true });
      if (trashed) return null;
    }

    await Item.create({
      name, type: "folder", parent, owner,
      storageProvider: "local", trashed: false, system: true,
    });

    // Re-read: if another process created one at the same moment, merge.
    const after = await liveFolders(owner, parent, name);
    if (after.length > 1) await mergeInto(after[0], after.slice(1));
    return after[0];
  });
}

/**
 * Cleans the automatic folders of one user:
 *  - merges duplicate year / Docs folders (and the months inside them)
 *  - marks them as automatic folders
 *  - removes any Public / shared setting from them
 */
export async function consolidateRoot(owner: string) {
  const roots: any[] = await Item.find({ owner, parent: null, type: "folder", trashed: false })
    .sort({ _id: 1 })
    .select("_id name owner parent org system")
    .lean();

  const first = new Map<string, any>();
  const extras = new Map<string, any[]>();

  for (const folder of roots) {
    if (!isRootSystemName(folder.name)) continue;
    if (!first.has(folder.name)) { first.set(folder.name, folder); continue; }
    extras.set(folder.name, [...(extras.get(folder.name) || []), folder]);
  }

  for (const [name, list] of extras) {
    await withLock(`${owner}:root:${name}`, () => mergeInto(first.get(name), list));
  }

  const ids = [...first.values()].map((f) => f._id);
  if (!ids.length) return;

  // Months inside each year folder.
  for (const folder of first.values()) {
    if (isYearName(folder.name)) {
      await withLock(`${owner}:${folder._id}:months`, () =>
        consolidateChildren(owner, String(folder._id)),
      );
    }
  }

  await Item.updateMany(
    { _id: { $in: ids }, $or: [{ system: { $ne: true } }, { org: { $ne: "none" } }] },
    { $set: { system: true, org: "none" } },
  );

  // Month folders: same treatment.
  await Item.updateMany(
    {
      owner,
      parent: { $in: [...first.values()].filter((f) => isYearName(f.name)).map((f) => f._id) },
      type: "folder",
      name: { $regex: /^(0[1-9]|1[0-2]) - [A-Za-z]+$/ },
      $or: [{ system: { $ne: true } }, { org: { $ne: "none" } }],
    },
    { $set: { system: true, org: "none" } },
  );
}

/**
 * Automatic folders of OTHER people that match this folder (same year / month /
 * Docs). Their public files are shown inside the matching folder of the viewer.
 */
export async function equivalentFolderIds(folder: any): Promise<string[]> {
  const owner = String(folder.owner);

  if (!folder.parent) {
    const others: any[] = await Item.find({
      parent: null, type: "folder", name: folder.name, trashed: false, owner: { $ne: owner },
    }).select("_id").lean();
    return others.map((f) => String(f._id));
  }

  const year: any = await Item.findById(folder.parent).select("name parent").lean();
  if (!year || year.parent || !isYearName(year.name)) return [];

  const otherYears: any[] = await Item.find({
    parent: null, type: "folder", name: year.name, trashed: false, owner: { $ne: owner },
  }).select("_id").lean();

  if (!otherYears.length) return [];

  const others: any[] = await Item.find({
    parent: { $in: otherYears.map((y) => y._id) },
    type: "folder", name: folder.name, trashed: false,
  }).select("_id").lean();

  return others.map((f) => String(f._id));
}
