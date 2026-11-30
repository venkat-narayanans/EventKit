export interface ContactPayload {
  name: string;
  email: string;
  institution: string;
  subject: string;
  message: string;
}

export function validateContactPayload(body: Partial<ContactPayload>): {
  valid: boolean;
  error?: string;
} {
  const name = (body.name || "").trim();
  const email = (body.email || "").trim();
  const message = (body.message || "").trim();

  if (name.length < 2) {
    return { valid: false, error: "Please enter your full name." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, error: "Please provide a valid email address." };
  }
  if (message.length < 10) {
    return {
      valid: false,
      error: "Please include a brief message (at least 10 characters).",
    };
  }
  return { valid: true };
}
