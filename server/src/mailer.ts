export const LOCALES = ['it', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const isLocale = (v: unknown): v is Locale => typeof v === 'string' && (LOCALES as readonly string[]).includes(v);

/** Sends the sign-in code. Throws if the email could not be sent. */
export type Mailer = (to: string, code: string, locale: Locale) => Promise<void>;

const TEXTS: Record<Locale, { subject: (code: string) => string; text: (code: string) => string }> = {
  it: {
    subject: (code) => `${code} è il tuo codice Scambiaposti`,
    text: (code) => `Il tuo codice di accesso a Scambiaposti è ${code}.\n\nScade tra 10 minuti. Se non l'hai chiesto tu, ignora questa email.`,
  },
  en: {
    subject: (code) => `${code} is your Scambiaposti code`,
    text: (code) => `Your Scambiaposti sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, ignore this email.`,
  },
};

export const emailFor = (code: string, locale: Locale) => ({ subject: TEXTS[locale].subject(code), text: TEXTS[locale].text(code) });

/**
 * Development: prints the code in the server terminal, so no email account is needed.
 * Production: set RESEND_API_KEY and MAIL_FROM to send real emails through Resend.
 */
export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const key = env.RESEND_API_KEY;
  if (!key) {
    return async (to, code, locale) => {
      console.log(`\n  >> Codice per ${to} [${locale}]: ${code}   (email non inviata: RESEND_API_KEY non impostata)\n`);
    };
  }
  const from = env.MAIL_FROM;
  if (!from) throw new Error('MAIL_FROM è obbligatorio quando RESEND_API_KEY è impostata.');
  return async (to, code, locale) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], ...emailFor(code, locale) }),
    });
    if (!res.ok) throw new Error(`Invio email fallito: ${res.status} ${await res.text()}`);
  };
}
