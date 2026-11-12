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
  if (text.includes("rate limit")) {
    return "تلاش‌های بیش از حد؛ کمی بعد دوباره امتحان کنید";
  }
  return "انجام درخواست ممکن نشد، دوباره تلاش کنید";
}
