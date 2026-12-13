# Railway Volume — push er por ID/login harabe na

Problem: Railway te prottek push/redeploy e server er file muche jay, tai
database (account, login session, saved Qiwa candidate) hariye jeto —
prottek bar notun ID khule login kora lagto.

Solution: Railway **Volume** — ekta permanent disk. Ekbar lagale database
oikhane thakbe, push/redeploy e harabe na. Code ekhon nijei bujhbe:
Volume `/data` te thakle database automatic `/data/app.db` te jabe,
kono setting/env var lagbe na.

## Railway dashboard steps (ekbar, 2 minute)

1. Railway dashboard → project **veoglobalproject** → service ta select koro
2. **Settings** tab → **Volumes** section → **Add Volume** / **New Volume**
3. Mount path dao: **`/data`** (exact ei tai)
4. Volume create hole service ta **redeploy** hobe (na hole Deployments →
   Redeploy dao)
5. Deploy sesh hole site khule **ekbar** ID khule login koro (ei bar last)
6. Erpor joto push hok, account/login/candidate sob thakbe

Optional: Variables e `DATABASE_PATH=/data/app.db` dileo hobe, kintu
lagbe na — code nijei `/data` pele oikhane database rakhbe.

Check: Railway → Deployments → Logs e dekhba
`[db] path=/data/app.db users=... sessions=...` — path `/data/app.db`
hole bujhba Volume kaj korteche.

Note: Volume laganor ager data ferot ashbe na (muche geche). Volume
laganor por theke sob permanent.
