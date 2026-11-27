import mongoose, { Schema, models, model } from "mongoose";

// ------------------------------------
// COMMON REFERENCES AND PERMISSIONS
// ------------------------------------

const ref = {
  type: Schema.Types.ObjectId,
  ref: "User",
};

const shared = [
  {
    _id: false,
    user: ref,
    role: {
      type: String,
      enum: ["view", "edit"],
      default: "view",
    },
  },
];

const org = {
  type: String,
  enum: ["none", "view", "edit"],
  default: "none",
};

// ------------------------------------
// USER MODEL
// ------------------------------------

const userSchema = new Schema(
  {
    name: {
      type: String,
      trim: true,
      required: true,
    },

    email: {
      type: String,
      unique: true,
      lowercase: true,
      trim: true,
      required: true,
    },

    personalEmail: {
      type: String,
      lowercase: true,
      trim: true,
      default: "",
    },

    passwordHash: {
      type: String,
      required: true,
    },

    role: {
      type: String,
      enum: ["admin", "member"],
      default: "member",
    },

    active: {
      type: Boolean,
      default: true,
    },

    // Employees with this flag can edit the Organisation calendar.
    // Administrators can always edit it, so the flag only matters for members.
    orgCalendarEditor: {
      type: Boolean,
      default: false,
    },

    // Existing mailbox integration
    mailboxId: {
      type: String,
      default: "",
    },

    mailboxStatus: {
      type: String,
      enum: ["pending", "active", "failed", "not_created"],
      default: "not_created",
    },

    invitationStatus: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending",
    },

    invitationSentAt: {
      type: Date,
      default: null,
    },

    // Sign-in tracking (shown in Admin > Users)
    firstLoginAt: {
      type: Date,
      default: null,
    },

    lastLoginAt: {
      type: Date,
      default: null,
    },

    loginCount: {
      type: Number,
      default: 0,
    },

    // null = the temporary / admin-set password has not been changed yet
    passwordChangedAt: {
      type: Date,
      default: null,
    },

    // Last time an admin asked this user to connect Google
    googleReminderSentAt: {
      type: Date,
      default: null,
    },

    // Password recovery (used by /api/auth/forgot-password and reset-password)
    passwordResetTokenHash: {
      type: String,
      default: "",
      select: false,
    },

    passwordResetExpiresAt: {
      type: Date,
      default: null,
      select: false,
    },

    passwordResetRequestedAt: {
      type: Date,
      default: null,
      select: false,
    },
  },
  { timestamps: true },
);

export const User = models.User || model("User", userSchema);

// ------------------------------------
// WORKSPACE APPLICATION SETTINGS
// ------------------------------------

const workspaceSettingsSchema = new Schema(
  {
    key: {
      type: String,
      default: "workspace",
      unique: true,
      required: true,
    },

    apps: {
      drive: { type: Boolean, default: true },
      docs: { type: Boolean, default: true },
      sheets: { type: Boolean, default: true },
      calendar: { type: Boolean, default: true },
      meet: { type: Boolean, default: true },
      chat: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
    },

    updatedBy: {
      type: String,
      default: "",
    },
  },
  { timestamps: true },
);

export const WorkspaceSettings =
  models.WorkspaceSettings ||
  model("WorkspaceSettings", workspaceSettingsSchema);

// ------------------------------------
// DRIVE ITEM MODEL
// ------------------------------------

const itemSchema = new Schema(
  {
    name: String,

    type: {
      type: String,
      enum: ["folder", "file"],
    },

    parent: {
      type: Schema.Types.ObjectId,
      default: null,
    },

    owner: ref,

    size: {
      type: Number,
      default: 0,
    },

    uploaded: {
      type: Number,
      default: 0,
    },

    mime: String,

    // Where the actual file is stored
    storageProvider: {
      type: String,
      enum: ["local", "google"],
      default: "local",
      index: true,
    },

    // Google Docs / Sheets references
    googleFileId: {
      type: String,
      default: "",
      index: true,
    },

    googleWebViewLink: {
      type: String,
      default: "",
    },

    googleResourceType: {
      type: String,
      enum: ["document", "spreadsheet", ""],
      default: "",
    },

    // ------------------------------------
    // GOOGLE BACKUP / SYNCHRONIZATION
    // ------------------------------------

    backupStatus: {
      type: String,
      enum: ["not_started", "pending", "synced", "failed"],
      default: "not_started",
      index: true,
    },

    backupMimeType: {
      type: String,
      default: "",
    },

    backupFormat: {
      type: String,
      enum: ["docx", "xlsx", ""],
      default: "",
    },

    // Time the VPS backup was successfully created
    lastSyncedAt: {
      type: Date,
      default: null,
    },

    // Latest modification time reported by Google
    googleModifiedTime: {
      type: Date,
      default: null,
    },

    // Google modification time captured by the last
    // successful VPS backup.
    backupSourceModifiedTime: {
      type: Date,
      default: null,
    },

    lastSyncError: {
      type: String,
      default: "",
    },

    // ------------------------------------
    // EXISTING DRIVE FIELDS
    // ------------------------------------

    trashed: {
      type: Boolean,
      default: false,
    },

    // Automatic folders (year / month / Docs). They have no Public / Private
    // setting; only the files and folders inside them do.
    system: {
      type: Boolean,
      default: false,
    },

    // Files uploaded from Chat. They are hidden from Drive listings and
    // can only be downloaded by members of the chat they were sent in.
    chatAttachment: {
      type: Boolean,
      default: false,
      index: true,
    },

    // Individual employee permissions
    shared,

    // Organisation-wide permissions
    org,

    // Google permissions created and managed by EduOne.
    // These IDs allow Private mode to remove only permissions
    // created by the organisation visibility feature.
    googleOrgPermissions: [
      {
        _id: false,

        user: {
          type: Schema.Types.ObjectId,
          ref: "User",
        },

        email: {
          type: String,
          lowercase: true,
          trim: true,
        },

        permissionId: {
          type: String,
          required: true,
        },
      },
    ],

    // Anyone-with-link access settings
    linkAccess: {
      enabled: {
        type: Boolean,
        default: false,
      },

      tokenHash: {
        type: String,
        default: "",
        select: false,
      },

      role: {
        type: String,
        enum: ["view", "edit"],
        default: "view",
      },

      expiresAt: {
        type: Date,
        default: null,
      },

      createdAt: {
        type: Date,
        default: null,
      },
    },

    // Most recent recorded access
    lastAccessedAt: {
      type: Date,
      default: null,
    },

    // Total recorded view events
    accessCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

itemSchema.index({
  owner: 1,
  parent: 1,
  trashed: 1,
});

itemSchema.index({
  owner: 1,
  backupStatus: 1,
});

itemSchema.index({
  owner: 1,
  storageProvider: 1,
  backupSourceModifiedTime: 1,
});

export const Item = models.Item || model("Item", itemSchema);

// ------------------------------------
// FILE ACTIVITY MODEL
// ------------------------------------

const fileActivitySchema = new Schema(
  {
    item: {
      type: Schema.Types.ObjectId,
      ref: "Item",
      required: true,
      index: true,
    },

    actor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    actorName: {
      type: String,
      default: "Anonymous",
    },

    actorEmail: {
      type: String,
      default: "",
    },

    action: {
      type: String,
      enum: [
        "view",
        "download",
        "upload",
        "edit",
        "rename",
        "share",
        "unshare",
        "link_created",
        "link_revoked",
        "delete",
        "restore",
      ],
      required: true,
    },

    accessMethod: {
      type: String,
      enum: ["owner", "direct", "organisation", "link"],
      default: "direct",
    },

    details: {
      type: String,
      default: "",
    },
  },
  { timestamps: true },
);

fileActivitySchema.index({
  item: 1,
  createdAt: -1,
});

export const FileActivity =
  models.FileActivity || model("FileActivity", fileActivitySchema);

// ------------------------------------
// LEGACY DOCS AND SHEETS MODEL
// ------------------------------------

const docSchema = new Schema(
  {
    title: String,

    kind: {
      type: String,
      enum: ["doc", "sheet"],
    },

    content: {
      type: String,
      default: "",
    },

    owner: ref,

    rev: {
      type: Number,
      default: 0,
    },

    updatedBy: String,

    shared,
    org,
  },
  { timestamps: true },
);

export const Doc = models.Doc || model("Doc", docSchema);

// ------------------------------------
// LEGACY CALENDAR EVENT MODEL
// ------------------------------------

const eventSchema = new Schema(
  {
    title: String,
    desc: String,
    start: Date,
    end: Date,
    room: String,
    createdBy: String,

    googleEventId: {
      type: String,
      default: "",
      index: true,
    },

    googleCalendarId: {
      type: String,
      default: "",
    },

    googleMeetLink: {
      type: String,
      default: "",
    },

    googleSpaceName: {
      type: String,
      default: "",
    },

    googleHtmlLink: {
      type: String,
      default: "",
    },

    organizerUser: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    meetingStatus: {
      type: String,
      enum: ["scheduled", "live", "ended", "cancelled"],
      default: "scheduled",
      index: true,
    },

    // personal = only the creator sees it.
    // org      = Organisation calendar (legacy events without a value are org).
    scope: {
      type: String,
      enum: ["personal", "org"],
      default: "org",
      index: true,
    },

    // event   = calendar entry.
    // meeting = created from the Meet page (shown to the people invited).
    kind: {
      type: String,
      enum: ["event", "meeting"],
      default: "event",
    },

    // everyone = all active members.
    // selected = only the creator and the people in `audience`.
    // private  = only the creator.
    visibility: {
      type: String,
      enum: ["everyone", "selected", "private"],
      default: "everyone",
    },

    audience: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      default: [],
      index: true,
    },
  },
  { timestamps: true },
);

eventSchema.index({ scope: 1, organizerUser: 1, start: 1 });

export const Event = models.Event || model("Event", eventSchema);

// ------------------------------------
// LEGACY CHAT MESSAGE MODEL
// ------------------------------------

const messageSchema = new Schema(
  {
    channel: {
      type: String,
      index: true,
    },

    from: ref,
    name: String,
    text: String,

    googleSpaceName: {
      type: String,
      default: "",
    },

    googleMessageName: {
      type: String,
      default: "",
    },

    googleThreadName: {
      type: String,
      default: "",
    },

    // Files sent in this message (stored as hidden Drive items).
    attachments: {
      type: [
        {
          _id: false,
          item: { type: Schema.Types.ObjectId, ref: "Item" },
          name: String,
          mime: String,
          size: Number,

          // upload = protected file sent from the computer (hidden from Drive)
          // drive  = an existing Drive file that was attached
          source: {
            type: String,
            enum: ["upload", "drive"],
            default: "upload",
          },
        },
      ],
      default: [],
    },
  },
  { timestamps: true },
);

messageSchema.index({ "attachments.item": 1 });

export const Message = models.Message || model("Message", messageSchema);

// ------------------------------------
// CHAT GROUPS
// channel id used by messages = "group:<groupId>"
// ------------------------------------

const chatGroupSchema = new Schema(
  {
    name: {
      type: String,
      trim: true,
      required: true,
      maxlength: 80,
    },

    members: {
      type: [{ type: Schema.Types.ObjectId, ref: "User" }],
      default: [],
      index: true,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

export const ChatGroup =
  models.ChatGroup || model("ChatGroup", chatGroupSchema);

// ------------------------------------
// IN-APP NOTIFICATIONS
// `key` groups repeated notifications (for example every unread message
// of one chat is one notification with a counter).
// ------------------------------------

const notificationSchema = new Schema({
  user: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    index: true,
  },

  type: {
    type: String,
    enum: ["calendar", "meeting", "chat", "system"],
    default: "system",
  },

  title: { type: String, default: "" },
  body: { type: String, default: "" },
  link: { type: String, default: "" },

  key: { type: String, default: "", index: true },
  count: { type: Number, default: 1 },
  read: { type: Boolean, default: false, index: true },

  createdAt: { type: Date, default: Date.now, index: true },
});

notificationSchema.index({ user: 1, read: 1, createdAt: -1 });

// Notifications older than 60 days are removed automatically.
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 86400 });

export const Notification =
  models.Notification || model("Notification", notificationSchema);

// ------------------------------------
// GOOGLE ACCOUNT CONNECTION
// ------------------------------------

const googleConnectionSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    googleId: {
      type: String,
      required: true,
    },

    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },

    accessTokenEncrypted: {
      type: String,
      default: "",
      select: false,
    },

    refreshTokenEncrypted: {
      type: String,
      default: "",
      select: false,
    },

    tokenExpiresAt: {
      type: Date,
      default: null,
    },

    // OAuth scopes granted by the employee
    scopes: {
      type: [String],
      default: [],
    },

    connectedAt: {
      type: Date,
      default: Date.now,
    },

    // Set when Google rejects the saved token (expired / revoked).
    needsReconnect: {
      type: Boolean,
      default: false,
    },

    lastError: {
      type: String,
      default: "",
    },
  },
  { timestamps: true },
);

export const GoogleConnection =
  models.GoogleConnection || model("GoogleConnection", googleConnectionSchema);

// ------------------------------------
// EXPORTS
// ------------------------------------

export { mongoose };
