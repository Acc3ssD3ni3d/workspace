/**
 * True when a Google problem is about the user's saved connection
 * (not connected, token expired / revoked) and not about the file itself.
 */
export function isGoogleAuthError(error: any) {
  const message = String(error?.message || "");

  return (
    error?.code === "GOOGLE_AUTH" ||
    error?.response?.data?.error === "invalid_grant" ||
    /Google authentication expired|Google account is not connected|refresh token is missing/i.test(
      message,
    )
  );
}
