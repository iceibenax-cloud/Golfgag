export function readRecoveryLink(search: string, hash: string) {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ""));
  const code = fragment.get("error_code") || query.get("error_code");
  if (code === "otp_expired" || code === "flow_state_expired") return { state: "expired" as const };
  if (fragment.has("error") || query.has("error")) return { state: "invalid" as const };

  const access_token = fragment.get("access_token");
  const refresh_token = fragment.get("refresh_token");
  if (fragment.get("type") !== "recovery" || !access_token || !refresh_token) {
    return { state: "invalid" as const };
  }
  return { state: "ready" as const, access_token, refresh_token };
}

export function recoveryDestination(hash: string) {
  return readRecoveryLink("", hash).state === "ready" ? `/reset-password${hash}` : null;
}

export function resetRequestMessage(error?: { code?: string; status?: number } | null) {
  if (!error || error.code === "user_not_found" || error.code === "email_not_confirmed") {
    return { success: true, text: "ถ้าอีเมลนี้ใช้สมัคร Golfgag ไว้ ให้เปิดลิงก์ล่าสุดในอีเมลเพื่อตั้งรหัสใหม่ หากไม่เห็น ลองดูในจดหมายขยะ" };
  }
  if (error.status === 429 || error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit") {
    return { success: false, text: "ขอลิงก์ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่" };
  }
  if (error.code === "email_address_invalid") {
    return { success: false, text: "กรุณาตรวจสอบรูปแบบอีเมลแล้วลองอีกครั้ง" };
  }
  return { success: false, text: "ส่งลิงก์ไม่ได้ในตอนนี้ กรุณาลองอีกครั้งภายหลัง" };
}
