# WorkoutPlanner

Pass – träningsappen (singelfil-PWA, `index.html`).

## Synk (`/api/pass`)

Mallar och loggade pass synkas mot en liten Vercel Function som sparar i Upstash Redis
(Vercel Marketplace). localStorage är fortfarande appens lagring; utan nät eller token
fungerar allt som förut. Löppass och pågående pass synkas inte.

### Sätta upp (en gång)

1. Vercel → projektet `trana` → Storage → lägg till **Upstash for Redis** (gratisplanen räcker)
   och koppla till projektet. Det sätter `KV_REST_API_URL` och `KV_REST_API_TOKEN`.
2. Lägg till miljövariabeln `PASS_SYNC_TOKEN` (lång slumpsträng, t.ex. `openssl rand -hex 32`).
3. Deploya. I appen: tryck på synkraden längst ner på startsidan, klistra in token.

### API

Alla anrop: `Authorization: Bearer $PASS_SYNC_TOKEN`.

- `GET /api/pass` → `{ "templates": {id: mall}, "sessions": {id: pass} }`
- `POST /api/pass` med `{ "put": { "templates"?: {id: mall}, "sessions"?: {id: pass} }, "del": { "templates"?: [id], "sessions"?: [id] } }`

Exempel från Macen (lägg till ett pass loggat på iPoden):

```sh
curl -s -X POST https://trana-styrka.vercel.app/api/pass \
  -H "Authorization: Bearer $PASS_SYNC_TOKEN" -H "Content-Type: application/json" \
  -d '{"put":{"sessions":{"ipod-2026-12-20-1":{"id":"ipod-2026-12-20-1","kind":"styrka", ...}}}}'
```

Passet dyker upp i appen nästa gång den synkar (vid start, när den kommer i förgrunden
eller efter en ändring).
