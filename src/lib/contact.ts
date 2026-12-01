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
  const institution = (body.institution || "").trim();
  const subject = (body.subject || "").trim();
  const message = (body.message || "").trim();

  if (name.length < 2 || name.length > 120) {
    return { valid: false, error: "Please enter your full name (2-120 characters)." };
  }
  if (email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return { valid: false, error: "Please provide a valid email address." };
  }
  if (institution.length > 160 || subject.length > 160) {
    return { valid: false, error: "Institution or subject exceeds maximum length." };
  }
  if (message.length < 10 || message.length > 4000) {
    return {
      valid: false,
      error: "Please include a brief message (10-4000 characters).",
    };
  }
  return { valid: true };
}
