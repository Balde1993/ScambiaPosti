# Scambiaposti: server su VPS e pubblicazione sugli store

Guida passo passo. Sostituisci sempre `tuodominio.it` con il tuo dominio. I comandi preceduti da `$` vanno sulla VPS, via SSH. Quelli in PowerShell vanno sul tuo PC, nella cartella del progetto.

> Prezzi, versioni e regole degli store cambiano spesso: ricontrollali al momento.

---

## 0. Cosa serve prima

| Cosa | Perché | Costo indicativo |
|---|---|---|
| Un dominio (es. `tuodominio.it`) | HTTPS per il server e invio email dei codici agli utenti | 10–15 € all'anno |
| Una VPS Ubuntu 24.04 LTS (Hetzner, OVH, …) | Il server dell'app, sempre acceso | 4–6 € al mese |
| Dominio verificato su Resend | Con `onboarding@resend.dev` i codici arrivano **solo a te** | Gratis fino a una soglia |
| Apple Developer Program | App Store e TestFlight | 99 $ all'anno |
| Google Play Console | Play Store | 25 $ una tantum |

---

## 1. Dominio e DNS

Nel pannello del dominio crea due cose:

1. **Server:** un record `A` per `api.tuodominio.it` che punta all'indirizzo IPv4 della VPS. Se la VPS ha anche IPv6, aggiungi un record `AAAA`.
2. **Email:** su Resend → *Domains* → *Add domain*, inserisci `tuodominio.it` e copia nel DNS i record che Resend ti mostra (SPF/DKIM). Aspetta lo stato "Verified".

---

## 2. Preparare la VPS

Accedi alla VPS:

```powershell
ssh root@IP_DELLA_VPS
```

Aggiorna il sistema, attiva il firewall (SSH, HTTP, HTTPS) e crea l'utente di servizio:

```
$ apt update && apt upgrade -y
$ apt install -y git ufw
$ ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
$ useradd --system --create-home --home-dir /var/lib/scambiaposti --shell /usr/sbin/nologin scambiaposti
$ mkdir -p /opt/scambiaposti && chown scambiaposti: /opt/scambiaposti
```

**Node.js:** usa la stessa versione principale dello sviluppo. Sul PC c'è la 26; controlla con `node -v`. Le istruzioni ufficiali sono su https://nodejs.org/en/download (per Ubuntu, il pacchetto NodeSource o `nvm`). Alla fine `node -v` sulla VPS deve mostrare `v26.x`, e il binario deve essere in `/usr/bin/node`.

**Caddy:** fa da HTTPS automatico davanti al server. Installalo con le istruzioni ufficiali per Ubuntu: https://caddyserver.com/docs/install#debian-ubuntu-raspbian

---

## 3. Scaricare il codice

Il repository è privato, quindi serve una **deploy key** di sola lettura:

```
$ sudo -u scambiaposti mkdir -p /var/lib/scambiaposti/.ssh
$ sudo -u scambiaposti ssh-keygen -t ed25519 -N "" -f /var/lib/scambiaposti/.ssh/id_ed25519
$ cat /var/lib/scambiaposti/.ssh/id_ed25519.pub
```

Copia la chiave mostrata su GitHub → repository → *Settings* → *Deploy keys* → *Add deploy key*, senza permesso di scrittura. Poi:

```
$ sudo -u scambiaposti git clone --branch feat/prima-versione git@github.com:Balde1993/ScambiaPosti.git /opt/scambiaposti
$ cd /opt/scambiaposti/server && sudo -u scambiaposti npm ci --omit=dev
$ sudo -u scambiaposti mkdir -p /opt/scambiaposti/server/data
```

> I file di servizio in `server/deploy/` si aspettano il codice in `/opt/scambiaposti`: se scegli un'altra cartella, adatta i percorsi lì.

Quando unirai il branch in `main`, usa `--branch main`.

---

## 4. Configurazione del server (`.env`)

Genera una chiave segreta nuova. Non riusare quella di sviluppo.

```
$ node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Crea il file `/opt/scambiaposti/server/.env` (ad esempio con `sudo -u scambiaposti nano /opt/scambiaposti/server/.env`):

```
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
TRUST_PROXY=1
AUTH_SECRET=la-chiave-generata-sopra
RESEND_API_KEY=la-tua-chiave-resend
MAIL_FROM=Scambiaposti <accesso@tuodominio.it>
```

Proteggilo:

```
$ chmod 600 /opt/scambiaposti/server/.env
```

> **Conserva `AUTH_SECRET` in un posto sicuro, ad esempio un password manager.** Firma i codici di accesso e riconosce le carte d'imbarco già usate: se la cambi o la perdi, le carte già registrate non vengono più riconosciute.

---

## 5. Avvio automatico, HTTPS e backup

I file pronti sono in `server/deploy/`:

```
$ cd /opt/scambiaposti/server/deploy
$ cp scambiaposti.service scambiaposti-backup.service scambiaposti-backup.timer /etc/systemd/system/
$ systemctl daemon-reload
$ systemctl enable --now scambiaposti scambiaposti-backup.timer
$ systemctl status scambiaposti --no-pager
```

Configura Caddy, sostituendo il dominio:

```
$ sed 's/api.example.com/api.tuodominio.it/' Caddyfile > /etc/caddy/Caddyfile
$ systemctl reload caddy
```

Controlla dal PC che il server risponda:

```powershell
curl.exe https://api.tuodominio.it/health
```

Deve rispondere `{"ok":true}`. Il primo avvio può richiedere qualche secondo, mentre Caddy ottiene il certificato.

**Log del server:**

```
$ journalctl -u scambiaposti -f
```

---

## 6. Aggiornare il server

Ogni volta che pubblichi modifiche su GitHub:

```
$ cd /opt/scambiaposti
$ sudo -u scambiaposti git pull
$ cd server && sudo -u scambiaposti npm ci --omit=dev
$ systemctl restart scambiaposti
```

Le modifiche al database vengono applicate da sole all'avvio.

---

## 7. Backup

Ogni notte alle 03:30 il timer salva una copia del database in `/opt/scambiaposti/server/data/backups/` e tiene le ultime 14.

**Backup a mano:**

```
$ systemctl start scambiaposti-backup
```

**Copia sul PC, almeno ogni tanto.** Un backup sulla stessa VPS non ti protegge se perdi la VPS:

```powershell
scp root@IP_DELLA_VPS:/opt/scambiaposti/server/data/backups/*.db .
```

**Ripristino:**

```
$ systemctl stop scambiaposti
$ cp data/backups/scambiaposti-AAAA-MM-GG.db data/scambiaposti.db
$ rm -f data/scambiaposti.db-wal data/scambiaposti.db-shm
$ chown scambiaposti: data/scambiaposti.db
$ systemctl start scambiaposti
```

---

## 8. L'app: build con EAS

Una volta sola, prima della prima build:

1. Allinea i pacchetti Expo alla versione dell'SDK:

   ```powershell
   npx expo install --fix
   ```

2. Collega il progetto al tuo account Expo. Questo aggiunge `projectId` e `owner` in `app.json`:

   ```powershell
   npx eas-cli@latest init
   ```

3. Imposta l'indirizzo del server per le build di prova (`preview`) e per gli store (`production`):

   ```powershell
   npx eas-cli@latest env:create --name EXPO_PUBLIC_API_URL --value https://api.tuodominio.it --environment production --visibility plaintext
   ```

   ```powershell
   npx eas-cli@latest env:create --name EXPO_PUBLIC_API_URL --value https://api.tuodominio.it --environment preview --visibility plaintext
   ```

   Se la tua versione di EAS CLI non riconosce `env:create`, usa `env:set` con gli stessi parametri. Controlla con `npx eas-cli@latest env:list`.

   Una build senza questo indirizzo mostra subito "server non raggiungibile". Non usa mai, per errore, il PC di sviluppo.

**Notifiche push** (richieste di scambio e scambi fatti, anche con l'app chiusa). Una volta sola:

- **iPhone:** alla prima build `production` o `preview`, EAS chiede se configurare le notifiche push. Rispondi sì e lascia che crei la chiave APNs.
- **Android:** serve un progetto Firebase gratuito.
  1. Su https://console.firebase.google.com crea un progetto e aggiungi un'app Android con package `it.scambiaposti.app`.
  2. Scarica `google-services.json` nella cartella del progetto e aggiungi in `app.json`, dentro `android`: `"googleServicesFile": "./google-services.json"`. Di solito si tiene nel repository: identifica il progetto, non dà accesso all'invio.
  3. In Firebase → *Impostazioni progetto* → *Account di servizio* → *Genera nuova chiave privata*: scarichi un file JSON. **Questo invece è segreto: non metterlo nel repository.**
  4. Caricalo su EAS con `npx eas-cli@latest credentials` → Android → production → *Google Service Account* → *FCM V1*.

Il server non ha bisogno di chiavi per le push: le invia tramite il servizio di Expo. Solo se nel pannello Expo attivi la "enhanced push security", aggiungi `EXPO_ACCESS_TOKEN` nel `.env` del server.

In Expo Go le push dal server non arrivano (su Android di sicuro, su iPhone non è garantito): l'app usa allora le notifiche locali, solo mentre è aperta. Le push vere si provano con una build `preview`.

**Accesso con Apple e Google.** Una volta sola:

- **Apple** (solo iPhone): non serve altro. EAS attiva la funzione "Sign in with Apple" sull'identificativo dell'app alla prima build. Il server accetta i token per `it.scambiaposti.app`; in sviluppo anche quelli di Expo Go, dove l'accesso con Apple funziona già.
- **Google**: su https://console.cloud.google.com crea un progetto (o usa quello di Firebase). In *API e servizi* → *Schermata consenso OAuth* inserisci nome dell'app, email di contatto e link all'informativa privacy. Poi in *Credenziali* → *Crea credenziali* → *ID client OAuth* creane tre:
  1. **Web**: il suo ID è quello che il server controlla.
  2. **iOS**, con bundle ID `it.scambiaposti.app`: ti dà un ID client iOS e uno "schema URL iOS" che inizia con `com.googleusercontent.apps.`.
  3. **Android**, con package `it.scambiaposti.app` e l'impronta **SHA-1** del certificato: la trovi con `npx eas-cli@latest credentials` → Android. Quando pubblichi sul Play Store aggiungi un secondo client Android con la SHA-1 di "Firma dell'app" che trovi in Play Console.

  Poi:
  - in `app.json` sostituisci `com.googleusercontent.apps.SOSTITUISCI-CON-IOS-URL-SCHEME` con lo schema URL iOS;
  - su EAS, per gli ambienti `development`, `preview` e `production`:

    ```powershell
    npx eas-cli@latest env:create --name EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID --value ID_CLIENT_WEB --environment production --visibility plaintext
    ```

    ```powershell
    npx eas-cli@latest env:create --name EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID --value ID_CLIENT_IOS --environment production --visibility plaintext
    ```

  - nel `.env` del server: `GOOGLE_CLIENT_IDS=ID_CLIENT_WEB`.

  Finché mancano questi valori il pulsante Google non compare. In Expo Go non compare mai: per provarlo serve una **build di sviluppo**, che si installa sul telefono come un'app e si collega a `npx expo start` come Expo Go:

  ```powershell
  npx eas-cli@latest build --profile development --platform ios
  ```

**Identificativi dell'app:** `it.scambiaposti.app`, sia per iOS (`ios.bundleIdentifier`) sia per Android (`android.package`) in `app.json`. **Si possono cambiare solo prima del primo caricamento sugli store**; dopo restano per sempre.

**Build di prova da installare sui tuoi telefoni** (Android: file .apk; iPhone: serve registrare il dispositivo, EAS ti guida):

```powershell
npx eas-cli@latest build --profile preview --platform android
```

**Build per gli store.** Il numero di build sale da solo, gestito da EAS:

```powershell
npx eas-cli@latest build --profile production --platform all
```

---

## 9. Pubblicare

### App Store (iPhone)

1. Su https://appstoreconnect.apple.com crea l'app con bundle ID `it.scambiaposti.app`.
2. Invia la build:

   ```powershell
   npx eas-cli@latest submit --platform ios --latest
   ```

3. La build arriva su **TestFlight**: provala con chi vuoi.
4. Compila la scheda:
   - descrizione;
   - screenshot (solo iPhone, l'app non supporta iPad);
   - URL dell'informativa privacy;
   - "Privacy nutrition label": email, nome e posto, usati solo per il servizio, non per tracciamento.
5. **Note per la revisione:** spiega che si può entrare con "Continua come ospite" e provare la simulazione dalla schermata di scansione, senza una carta vera.

### Play Store (Android)

1. Su https://play.google.com/console crea l'app.
2. Configura un **service account** Google per l'invio automatico, seguendo la guida https://docs.expo.dev/submit/android/
3. Invia la build. Va sulla traccia di test interno, come impostato in `eas.json`:

   ```powershell
   npx eas-cli@latest submit --platform android --latest
   ```

4. Gli **account personali nuovi** devono fare un test chiuso con un gruppo di tester per alcuni giorni prima della produzione. Controlla i numeri attuali in Play Console.
5. Compila la scheda e la sezione **"Sicurezza dei dati"**, con un **link web per chiedere la cancellazione dell'account**. Google lo richiede.

---

## 10. Cose ancora da fare prima del lancio

- [ ] **Informativa privacy** pubblicata online (it/en), con titolare del trattamento e contatto.
- [ ] **Pagina web per la cancellazione dell'account** (Play Store).
- [ ] **Screenshot e testi** per le schede degli store.
- [ ] **Icona e splash definitive.**
- [ ] **Firebase per le notifiche Android** (vedi sezione 8).
- [ ] **Ritocchi all'app:** pulsanti "Simula" e voli demo, da decidere se tenerli visibili nella versione pubblica.
