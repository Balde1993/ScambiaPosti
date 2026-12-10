/** Sends the sign-in code. Throws if the email could not be sent. */
export type Mailer = (to: string, code: string) => Promise<void>;

const subject = (code: string) => `${code} è il tuo codice Scambiaposti`;
const text = (code: string) =>
  `Il tuo codice di accesso a Scambiaposti è ${code}.\n\nScade tra 10 minuti. Se non l'hai chiesto tu, ignora questa email.`;

/**
 * Development: prints the code in the server terminal, so no email account is needed.
 * Production: set RESEND_API_KEY and MAIL_FROM to send real emails through Resend.
 */
export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const key = env.RESEND_API_KEY;
  if (!key) {
    return async (to, code) => {
      console.log(`\n  >> Codice per ${to}: ${code}   (email non inviata: RESEND_API_KEY non impostata)\n`);
    };
  }
  const from = env.MAIL_FROM;
  if (!from) throw new Error('MAIL_FROM è obbligatorio quando RESEND_API_KEY è impostata.');
  return async (to, code) => {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject: subject(code), text: text(code) }),
    });
    if (!res.ok) throw new Error(`Invio email fallito: ${res.status} ${await res.text()}`);
  };
}
