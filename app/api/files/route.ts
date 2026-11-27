import { guard, J } from "@/lib/http";
import { Item, User } from "@/lib/models";
import { load, roleOf } from "@/lib/perm";
import { QUOTA } from "@/lib/config";
import {
  consolidateRoot,
  equivalentFolderIds,
  isMonthName,
  isRootSystemName,
  isSystemFolder,
} from "@/lib/drive-structure";

const usedBytes = async () =>
  (
    await Item.aggregate([
      {
        $group: {
          _id: null,
          t: { $sum: "$size" },
        },
      },
    ])
  )[0]?.t || 0;

async function parentOf(folder: any) {
  return folder.parent
    ? Item.findById(folder.parent).select("name parent").lean()
    : null;
}

// ------------------------------------
// GET DRIVE ITEMS
// view = mine | shared | trash
// parent = folder id
// ------------------------------------

export const GET = guard(async (req, s) => {
  const u = new URL(req.url);

  const view = u.searchParams.get("view") || "mine";
  const parent = u.searchParams.get("parent") || null;

  // Files sent in Chat are protected and never listed in Drive.
  const visible = { trashed: false, chatAttachment: { $ne: true } };

  let q: any;

  // Folders whose public files are also shown inside the folder being opened
  // (the matching year / month / Docs folders of other people).
  let mergedParents: string[] = [];
  let openedParent: any = null;

  if (view === "mine" && !parent) {
    // Merge duplicate automatic folders (2026, 2027, Docs ...) of this user.
    try {
      await consolidateRoot(String(s.sub));
    } catch (error) {
      console.error("Folder consolidation failed:", error);
    }
  }

  if (view === "trash") {
    // TRASH: only my own deleted items.
    q = { owner: s.sub, trashed: true, chatAttachment: { $ne: true } };
  } else if (parent) {
    // INSIDE A FOLDER: everything in it that I am allowed to open.
    const folder = await load(Item, parent, s);
    openedParent = folder;
    q = { parent, ...visible };

    // Inside my own year / month / Docs folder, also show the files other
    // people made public in their matching folder.
    if (String(folder.owner) === String(s.sub) && isSystemFolder(folder, await parentOf(folder))) {
      mergedParents = await equivalentFolderIds(folder);

      if (mergedParents.length) {
        q = {
          ...visible,
          $or: [
            { parent },
            { parent: { $in: mergedParents }, org: { $in: ["view", "edit"] } },
          ],
        };
      }
    }
  } else if (view === "shared") {
    // SHARED WITH ME: only items another person shared with me directly.
    q = { ...visible, owner: { $ne: s.sub }, "shared.user": s.sub };
  } else {
    // MY DRIVE: my own files + files other people made public to the organisation.
    q = {
      ...visible,
      $or: [
        { owner: s.sub, parent: null },
        { owner: { $ne: s.sub }, org: { $in: ["view", "edit"] } },
      ],
    };
  }

  let items: any[] = await Item.find(q).sort({ type: -1, name: 1 }).lean();

  // Never list other people's automatic folders next to mine (that is what
  // created the "2026 / 2027 / Docs" duplicates with Public and Private tags).
  const foreignParents = new Set(mergedParents);
  items = items.filter((item: any) => {
    if (String(item.owner) === String(s.sub) || item.type !== "folder") return true;

    const atRoot = !item.parent && !parent && isRootSystemName(item.name);
    const inMerged = item.parent && foreignParents.has(String(item.parent)) &&
      (isMonthName(item.name) || item.system === true);

    return !(atRoot || inMerged);
  });

  // Names of the people who own items that are not mine.
  const otherOwners = [
    ...new Set(items.filter((i: any) => String(i.owner) !== String(s.sub)).map((i: any) => String(i.owner))),
  ];
  const owners: any[] = otherOwners.length
    ? await User.find({ _id: { $in: otherOwners } }).select("name").lean()
    : [];
  const ownerName = new Map(owners.map((o) => [String(o._id), o.name]));

  // Resolve permissions concurrently rather than waiting for one folder lookup
  // at a time for every row in the directory.
  const [out, used] = await Promise.all([
    Promise.all(items.map(async (item: any) => ({
      ...item,
      role: await roleOf(item, s),
      isMine: String(item.owner) === String(s.sub),
      ownerName: ownerName.get(String(item.owner)) || "",
      isSystem: isSystemFolder(item, openedParent),
      googleFileId: item.googleFileId || "",
      googleWebViewLink: item.googleWebViewLink || "",
      googleResourceType: item.googleResourceType || "",
      storageProvider: item.storageProvider || "local",
    }))),
    usedBytes(),
  ]);

  return J({ items: out, used, quota: QUOTA });
});

// ------------------------------------
// POST
// Create a folder or start a VPS upload
// ------------------------------------

export const POST = guard(async (req, s) => {
  const b = await req.json();

  const parent = b.parent || null;
  const name = String(b.name || "").trim();

  if (!name) {
    throw new Error("Name is required");
  }

  if (name.length > 255) {
    throw new Error("Name cannot exceed 255 characters");
  }

  if (parent) {
    const p = await load(Item, parent, s, "edit");

    if (p.type !== "folder") {
      throw new Error("Not a folder");
    }
  }

  // Create folder
  if (b.type === "folder") {
    // Never create two folders with the same name in the same place.
    const sameName = await Item.exists({
      owner: s.sub,
      parent,
      type: "folder",
      name,
      trashed: false,
    });

    if (sameName) {
      throw new Error("A folder with this name already exists here.");
    }

    const folder = await Item.create({
      name,
      type: "folder",
      parent,
      owner: s.sub,
      storageProvider: "local",
      trashed: false,
    });

    return J(folder, 201);
  }

  // Start normal VPS file upload
  if (b.type !== "file") {
    throw new Error("Invalid item type");
  }

  const size = Number(b.size);

  if (!Number.isSafeInteger(size) || size < 0) {
    throw new Error("Invalid file size");
  }

  if ((await usedBytes()) + size > QUOTA) {
    throw new Error("Storage quota reached. Ask an admin.");
  }

  const file = await Item.create({
    name,
    type: "file",
    parent,
    owner: s.sub,
    size,
    uploaded: 0,
    mime: b.mime || "application/octet-stream",

    // Normal uploaded files remain on VPS.
    storageProvider: "local",

    trashed: false,
  });

  return J(file, 201);
});
