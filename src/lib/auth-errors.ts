/** Friendly Persian messages for Better Auth errors. */
export function authErrorMessage(message?: string): string {
  const text = (message ?? "").toLowerCase();

  if (text.includes("invalid email or password") || text.includes("invalid password")) {
    return "ایمیل یا رمز عبور اشتباه است";
  }
  if (text.includes("already exists") || text.includes("already registered")) {
    return "با این ایمیل قبلاً حساب ساخته شده است";
  }
  if (text.includes("password") && text.includes("length")) {
    return "رمز عبور باید حداقل ۸ کاراکتر باشد";
  }
  if (text.includes("invalid email")) {
    return "ایمیل وارد شده معتبر نیست";
  }
  if (
    text.includes("invalid token") ||
    text.includes("token expired") ||
    text.includes("expired token")
  ) {
    return "لینک بازیابی منقضی شده یا قبلاً استفاده شده است؛ لینک تازه بگیرید";
  }
  if (text.includes("reset password isn't enabled")) {
    return "بازیابی رمز عبور موقتاً در دسترس نیست";
  }
  if (text.includes("user not found")) {
    return "حسابی با این مشخصات پیدا نشد";
  }
  if (text.includes("rate limit")) {
    return "تلاش‌های بیش از حد؛ کمی بعد دوباره امتحان کنید";
  }
  return "انجام درخواست ممکن نشد، دوباره تلاش کنید";
}
