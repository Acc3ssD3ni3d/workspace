import { guard, J } from "@/lib/http";
import { User } from "@/lib/models";
import { COOKIE, signSession } from "@/lib/auth";

export const runtime = "nodejs";

/* ==========================================================================
   MY PROFILE (any signed-in user)
   GET    -> { name, email, personalEmail, role }
   PATCH  { personalEmail }  and / or  { name }   (members and admins can edit their own name)
   The personal email receives calendar / meeting emails and password resets.
   Employees get one from the admin at onboarding; admins add their own here.
   ========================================================================== */
export const GET = guard(async (_req, s) => {
  const user: any = await User.findById(s.sub).select("name email personalEmail role").lean();
  if (!user) throw new Error("Account not found.");

  return J({
    name: user.name,
    email: user.email,
    personalEmail: user.personalEmail || "",
    role: user.role,
  });
});

export const PATCH = guard(async (req, s) => {
  const body = await req.json();

  // Edit my own name.
  if (body.name !== undefined) {
    const name = String(body.name).replace(/\s+/g, " ").trim();

    if (!name) throw new Error("Name cannot be empty.");
    if (name.length > 120) throw new Error("Name is too long (maximum 120 characters).");

    const user: any = await User.findByIdAndUpdate(s.sub, { $set: { name } }, { new: true })
      .select("name role")
      .lean();
    if (!user) throw new Error("Account not found.");

    const res = J({ ok: true, name: user.name, message: "Your name has been updated." });

    // Keep the signed-in session in sync with the new name.
    res.cookies.set(COOKIE, await signSession({ sub: String(s.sub), name: user.name, role: user.role }), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 604800,
    });

    return res;
  }

  const personalEmail = String(body.personalEmail ?? "").trim().toLowerCase();

  if (personalEmail) {
    if (personalEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(personalEmail)) {
      throw new Error("Enter a valid email address.");
    }

    // A personal email cannot be a company address of another account.
    const clash = await User.exists({ _id: { $ne: s.sub }, email: personalEmail });
    if (clash) throw new Error("That address is already used as a company email.");
  }

  await User.updateOne({ _id: s.sub }, { $set: { personalEmail } });

  return J({
    ok: true,
    personalEmail,
    message: personalEmail ? "Personal email saved." : "Personal email removed.",
  });
});
