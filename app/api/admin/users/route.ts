import { createHash, randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcryptjs";

import { guard, J } from "@/lib/http";
import { GoogleConnection, User } from "@/lib/models";
import { notifyUsers } from "@/lib/notify";
import { DOMAIN } from "@/lib/config";
import {
  createHostingerMailbox,
  deleteHostingerMailbox,
} from "@/lib/hostinger";
import {
  sendEmployeeInvitation,
  sendGoogleConnectEmail,
  sendPasswordResetEmail,
} from "@/lib/email";

function generateTemporaryPassword(length = 16) {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const numbers = "23456789";
  const special = "!@#$%*-_";
  const all = upper + lower + numbers + special;

  const chars = [
    upper[randomInt(upper.length)],
    lower[randomInt(lower.length)],
    numbers[randomInt(numbers.length)],
    special[randomInt(special.length)],
  ];

  while (chars.length < length) {
    chars.push(all[randomInt(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join("");
}

function normalizeLocalPart(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function isValidPersonalEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// GET: List all workspace users, with sign-in / password / Google status.
export const GET = guard(async () => {
  const users: any[] = await User.find()
    .select("-passwordHash")
    .sort({ createdAt: 1 })
    .lean();

  const connections: any[] = await GoogleConnection.find()
    .select("user email connectedAt needsReconnect")
    .lean();

  const byUser = new Map(connections.map((c) => [String(c.user), c]));

  return J(
    users.map((user) => {
      const connection = byUser.get(String(user._id));

      return {
        ...user,
        google: {
          connected: Boolean(connection),
          needsReconnect: Boolean(connection?.needsReconnect),
          email: connection?.email || "",
          connectedAt: connection?.connectedAt || null,
        },
      };
    }),
  );
}, true);

// POST: Create mailbox, workspace account and invitation.
export const POST = guard(async (req) => {
  const body = await req.json();

  const name = String(body.name || "").trim();
  const local = normalizeLocalPart(body.local);
  const personalEmail = String(body.personalEmail || "")
    .trim()
    .toLowerCase();

  const role = body.role === "admin" ? "admin" : "member";

  if (!name) {
    throw new Error("Employee name is required.");
  }

  if (name.length > 120) {
    throw new Error("Employee name is too long.");
  }

  if (!/^[a-z0-9._-]{2,40}$/.test(local)) {
    throw new Error("Enter a valid company email username.");
  }

  if (!isValidPersonalEmail(personalEmail)) {
    throw new Error("Enter a valid personal email address.");
  }

  if (personalEmail.length > 254) {
    throw new Error("Personal email address is too long.");
  }

  const email = `${local}@${DOMAIN}`.toLowerCase();

  const existingUser = await User.findOne({ email }).lean();

  if (existingUser) {
    throw new Error("This company email already exists.");
  }

  const temporaryPassword = generateTemporaryPassword();

  // Create Hostinger mailbox first.
  const mailbox = await createHostingerMailbox(local, temporaryPassword);

  let user;

  try {
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);

    user = await User.create({
      name,
      email,
      personalEmail,
      passwordHash,
      role,
      active: true,
      mailboxId: String(mailbox.id),
      mailboxStatus: "active",
      invitationStatus: "pending",
      invitationSentAt: null,
    });
  } catch (error) {
    console.error(
      "Workspace account creation failed after mailbox creation:",
      error,
    );

    throw new Error(
      "The company mailbox was created, but the workspace account could not be created. Check Hostinger before retrying.",
    );
  }

  // Send invitation.
  // Login URL is now generated internally from APP_URL in lib/email.ts.
  try {
    await sendEmployeeInvitation({
      name,
      personalEmail,
      companyEmail: email,
      temporaryPassword,
    });

    await User.findByIdAndUpdate(user._id, {
      invitationStatus: "sent",
      invitationSentAt: new Date(),
    });

    return J(
      {
        ok: true,
        message: `Employee account, company mailbox and invitation created successfully for ${email}.`,
        id: user._id,
        email,
        personalEmail,
        mailboxStatus: "active",
        invitationStatus: "sent",
      },
      201,
    );
  } catch (error) {
    console.error("Employee invitation email failed:", error);

    await User.findByIdAndUpdate(user._id, {
      invitationStatus: "failed",
    });

    return J(
      {
        ok: true,
        message: `Account and mailbox were created for ${email}, but the invitation email failed. The invitation needs to be resent.`,
        id: user._id,
        email,
        personalEmail,
        mailboxStatus: "active",
        invitationStatus: "failed",
      },
      201,
    );
  }
}, true);

// Sends the "connect your Google account" reminder (in-app + email).
async function remindGoogle(users: any[]) {
  let emailed = 0;

  await notifyUsers(
    users.map((user) => String(user._id)),
    {
      type: "system",
      title: "Connect your Google account",
      body: "Your administrator asked you to connect Google in Settings.",
      link: "/settings",
      key: "google-connect",
    },
  );

  for (const user of users) {
    if (user.personalEmail) {
      try {
        await sendGoogleConnectEmail({
          name: user.name,
          personalEmail: user.personalEmail,
        });
        emailed += 1;
      } catch (error) {
        console.error("Google reminder email failed:", error);
      }
    }
  }

  await User.updateMany(
    { _id: { $in: users.map((user) => user._id) } },
    { $set: { googleReminderSentAt: new Date() } },
  );

  return emailed;
}

// PATCH: Update user role, account status, name or password, or run an action:
//   action: "resend_invitation" | "send_reset_link" | "notify_google"
//   (notify_google with all:true reminds every active user without Google)
export const PATCH = guard(async (req, session) => {
  const body = await req.json();
  const id = String(body.id || "").trim();
  const action = String(body.action || "");

  if (action === "notify_google" && body.all === true) {
    const connected = await GoogleConnection.find({ needsReconnect: { $ne: true } })
      .select("user")
      .lean();

    const connectedIds = connected.map((c: any) => c.user);

    const targets: any[] = await User.find({
      active: true,
      _id: { $nin: connectedIds },
    })
      .select("name personalEmail")
      .lean();

    if (!targets.length) {
      return J({ ok: true, message: "Everyone has already connected Google." });
    }

    const emailed = await remindGoogle(targets);

    return J({
      ok: true,
      message: `Reminder sent to ${targets.length} user${targets.length === 1 ? "" : "s"} (${emailed} email${emailed === 1 ? "" : "s"}).`,
    });
  }

  if (!id) {
    throw new Error("User ID is required.");
  }

  const user = await User.findById(id);

  if (!user) {
    throw new Error("User not found.");
  }

  // ---- Actions ----
  if (action === "resend_invitation") {
    if (!user.personalEmail) {
      throw new Error("This user has no personal email. Add one before resending.");
    }

    // The first password is never stored, so a new temporary password is
    // created. The old one stops working.
    const temporaryPassword = generateTemporaryPassword();
    const previousHash = user.passwordHash;
    const previousChangedAt = user.passwordChangedAt || null;

    await User.updateOne(
      { _id: user._id },
      { $set: { passwordHash: await bcrypt.hash(temporaryPassword, 12), passwordChangedAt: null } },
    );

    try {
      await sendEmployeeInvitation({
        name: user.name,
        personalEmail: user.personalEmail,
        companyEmail: user.email,
        temporaryPassword,
      });
    } catch (error) {
      console.error("Invitation resend failed:", error);

      await User.updateOne(
        { _id: user._id },
        { $set: { passwordHash: previousHash, passwordChangedAt: previousChangedAt, invitationStatus: "failed" } },
      );

      throw new Error("The invitation email could not be sent. The password was not changed.");
    }

    await User.updateOne(
      { _id: user._id },
      { $set: { invitationStatus: "sent", invitationSentAt: new Date() } },
    );

    return J({
      ok: true,
      message: `Invitation with a new temporary password sent to ${user.personalEmail}.`,
    });
  }

  if (action === "send_reset_link") {
    if (!user.personalEmail) {
      throw new Error("This user has no personal email. Add one before sending a reset link.");
    }

    const configured = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL;
    if (!configured) throw new Error("APP_URL is not configured.");

    const token = randomBytes(32).toString("hex");

    await User.updateOne(
      { _id: user._id },
      {
        $set: {
          passwordResetTokenHash: createHash("sha256").update(token).digest("hex"),
          passwordResetExpiresAt: new Date(Date.now() + 30 * 60 * 1000),
          passwordResetRequestedAt: new Date(),
        },
      },
    );

    try {
      await sendPasswordResetEmail({
        name: user.name,
        personalEmail: user.personalEmail,
        resetUrl: `${configured.replace(/\/$/, "")}/reset-password?token=${token}`,
      });
    } catch (error) {
      await User.updateOne(
        { _id: user._id },
        { $set: { passwordResetTokenHash: "", passwordResetExpiresAt: null } },
      );
      console.error("Reset link email failed:", error);
      throw new Error("The reset email could not be sent.");
    }

    return J({ ok: true, message: `Password reset link sent to ${user.personalEmail}.` });
  }

  if (action === "notify_google") {
    const emailed = await remindGoogle([user]);

    return J({
      ok: true,
      message: emailed
        ? `${user.name} was notified in the app and by email.`
        : `${user.name} was notified in the app (no email sent).`,
    });
  }

  const updates: Record<string, unknown> = {};

  // Admins can edit anyone's name (users edit their own in Settings).
  if (body.name !== undefined) {
    const name = String(body.name).replace(/\s+/g, " ").trim();

    if (!name) throw new Error("Name cannot be empty.");
    if (name.length > 120) throw new Error("Name is too long.");

    updates.name = name;
  }

  if (typeof body.active === "boolean" && id !== String(session.sub)) {
    updates.active = body.active;
  }

  if (
    (body.role === "admin" || body.role === "member") &&
    id !== String(session.sub)
  ) {
    updates.role = body.role;
  }

  // Allows a member to edit the Organisation calendar.
  // Admins always can.
  if (typeof body.orgCalendarEditor === "boolean") {
    updates.orgCalendarEditor = body.orgCalendarEditor;
  }

  if (body.password !== undefined && body.password !== "") {
    const password = String(body.password);

    if (password.length < 8) {
      throw new Error("Password must contain at least 8 characters.");
    }

    if (password.length > 128) {
      throw new Error("Password is too long.");
    }

    updates.passwordHash = await bcrypt.hash(password, 12);

    // A password chosen by an admin is temporary: the user should change it.
    updates.passwordChangedAt = id === String(session.sub) ? new Date() : null;
  }

  if (Object.keys(updates).length === 0) {
    throw new Error("No valid changes were provided.");
  }

  await User.findByIdAndUpdate(id, updates, {
    runValidators: true,
  });

  return J({
    ok: true,
    message: "User updated successfully.",
  });
}, true);

// DELETE: Delete Hostinger mailbox first, then workspace account.
export const DELETE = guard(async (req, session) => {
  const body = await req.json();
  const id = String(body.id || "").trim();

  if (!id) {
    throw new Error("User ID is required.");
  }

  if (id === String(session.sub)) {
    throw new Error("You cannot delete your own administrator account.");
  }

  const user = await User.findById(id);

  if (!user) {
    throw new Error("User not found.");
  }

  // Delete the mailbox first.
  // If this fails, preserve the workspace account.
  if (user.mailboxId) {
    try {
      await deleteHostingerMailbox(String(user.mailboxId));
    } catch (error) {
      console.error("Hostinger mailbox deletion failed:", error);

      throw new Error(
        "Hostinger could not delete this employee's mailbox. The workspace account has been kept. Please check Hostinger and try again.",
      );
    }
  }

  // Delete workspace account after Hostinger accepts deletion.
  try {
    await User.findByIdAndDelete(id);
  } catch (error) {
    console.error(
      "Workspace account deletion failed after Hostinger mailbox deletion:",
      error,
    );

    throw new Error(
      "The Hostinger mailbox deletion was accepted, but the workspace account could not be deleted. Contact the administrator.",
    );
  }

  return J({
    ok: true,
    message: `${user.email} and its company mailbox deletion were successfully requested.`,
  });
}, true);
