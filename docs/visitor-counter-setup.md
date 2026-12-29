> **Historical implementation/QA snapshot — not current execution instructions.**
> Current hosting is Cloudflare Workers Static Assets from `main`; the hosting Worker name remains `mdeelicious-website-staging`. Locked Production resources `mdee-visits` and D1 `mdee-visits-production` have already been prepared separately from QA, with verified aggregate 0 and receipts 0. Both public and write gates remain false; the frontend draft remains disabled with an empty endpoint.
> Do not repeat resource creation, import/reset QA, rotate credentials, or follow the historical Vercel/OAuth blocker statements below as current instructions. Confirm live bindings and flags using the operator final-alignment evidence before any future action. No publication or activation is approved by this document. Manifest commit fields identify review/provenance bases, not a committed integrated draft.

# Kaunter sesi M'DEELICIOUS — integrasi terus Cloudflare (draf)

**Belum diluluskan untuk push/merge/deploy website.** Pemilik tidak mempunyai akses Vercel dan meluluskan pembangunan/QA terus ke Cloudflare tanpa Vercel Functions. Jangan meminta login Vercel semula. Tiada konfigurasi Vercel, DNS, GA4 atau website live diubah. Sumber Production mesti berasingan daripada QA dan memerlukan kelulusan lain.

## Reka bentuk
- Satu kaunter agregat dalam D1, bukan kaunter setiap halaman.
- Frontend berkongsi `mdee.visits.session.v1` dalam localStorage dan menggunakan Web Locks untuk mengelakkan increment serentak oleh tab berbeza. Had sesi ialah 30 minit tanpa aktiviti; aktiviti pada halaman yang dibiarkan terbuka juga boleh memulakan sesi baharu selepas tamat tempoh.
- Browser menghubungi Worker terus melalui GET `/public/total` atau POST `/public/visit`, tanpa Authorization/secret dalam frontend. Tiada Function Vercel untuk kaunter. Kod proxy lama dipelihara sebagai fixture regresi `tests/fixtures/legacy-counter-proxy.cjs`, bukan fail dalam `api/`.
- Public API memang anonymous. CORS/origin allowlist bukan authentication atau bukti manusia unik: klien bukan browser boleh memalsukan Origin dan UUID baharu. Guard saiz/method/UUID, deduplication dan throttle agregat best-effort per isolate mengurangkan kesilapan/burst, bukan jaminan anti-bot atau had global. Penyalahgunaan masih boleh menghabiskan kuota Free.
- Browser kini bersambung terus ke Cloudflare, yang menerima metadata rangkaian seperti IP/User-Agent sebagai hosting provider. Aplikasi tidak menyalin atau menyimpan metadata itu dalam D1. Request menggunakan credentials omit dan referrerPolicy no-referrer; POST hanya UUID sesi rawak. Privacy Notice BM/English mesti menerangkan perubahan laluan ini, bukan mengekalkan dakwaan proxy lama.
- Token tidak mengandungi butiran pelanggan. Worker menggunakan hash dengan tempoh deduplikasi 48 jam. GET `/total` dan `/public/total` hanya menjalankan SELECT jumlah, tanpa cleanup atau query tulis. Pemadaman fizikal dibuat berkelompok hanya pada POST increment sah apabila writes dibenarkan (maksimum 100 rekod serta satu digest sendiri yang tamat tempoh), tanpa memadam/mereset agregat. Rekod tamat tempoh boleh kekal lebih lama jika tiada POST increment diterima, writes dikunci atau terdapat backlog; bacaan GET tidak membersihkannya. Ini data teknikal pseudonim, bukan dakwaan sifar pemprosesan data peribadi. Hosting masih memproses maklumat rangkaian asas.
- Nilai agregat disimpan di D1, berasingan daripada deployment. Migrations mesti additive/IF NOT EXISTS dan tidak mereset jumlah; jangan padam database, jalankan reset atau menukar database binding setiap deployment.
- Tiada import angka GA4/historical atau nombor permulaan rekaan.
- Sebelum persediaan sebenar, footer memaparkan `Tidak tersedia`. Preview dan konfigurasi tidak lengkap fail closed; tiada akses counter Production.
- Respons refresh disusun supaya nilai lama tidak menimpa jumlah baharu. Jika kemas kini gagal setelah nilai sah diperoleh, nombor terakhir dikekalkan dengan label jelas terakhir disahkan/kemas kini tidak tersedia; jika belum ada nombor sah, paparan Tidak tersedia.
- Jika localStorage disekat atau Web Locks/crypto.randomUUID tidak tersedia, browser hanya membaca jumlah dan tidak cuba mengira secara tidak selamat. Clearing storage/private browsing/browser lain mempunyai batas pengiraan sesi. Kaunter bukan kiraan individu unik atau anti-bot yang terjamin.
- POST yang gagal tidak dicuba semula secara membuta tuli. Aktiviti biasa dalam sesi sama hanya mengemas kini masa aktiviti dan tidak semestinya membaca jumlah. Bacaan berlaku pada initial load/navigation, visibility/pageshow atau notifikasi BroadcastChannel. Backend idempotency mencegah permintaan UUID yang sama dikira dua kali dalam tempoh simpanan.

## Rujukan penyediaan akaun (sejarah — sudah selesai)
Jangan mengulang signup, mencipta semula QA atau mengulang migration. Akaun Free, Worker `mdee-visits-qa` dan D1 QA `54021a90-470c-4f0e-bb8f-f604b68e0df4` sudah disediakan; ujian private remote 4/4 terdahulu bukan bukti public API baharu.
1. Buka `https://dash.cloudflare.com/sign-up` dan daftar menggunakan email rasmi syarikat yang Rosidi kawal, contohnya email rasmi M'DEELICIOUS sedia ada.
2. Sahkan email. Aktifkan 2FA dan simpan recovery codes sendiri; jangan hantarkannya dalam chat.
3. Buka bahagian Workers & Pages/Compute dalam dashboard. Kekalkan **Workers Free**. Jangan pilih Workers Paid, trial berbayar atau memasukkan kad pembayaran untuk tugasan ini.
4. Tidak perlu menambah domain mdeelicious.com, menukar nameserver, DNS atau memindahkan hosting Vercel. Worker boleh menggunakan alamat workers.dev. Ia hanya backend kaunter bukan sistem transaksi kritikal.
5. Maklumkan bahawa akaun telah siap. Hubungkan melalui login OAuth rasmi Cloudflare/Wrangler pada PC yang digunakan untuk persediaan, selepas tindakan login itu dipersetujui; tidak perlu menghantar password atau API token di chat. Login Vercel bukan prasyarat menyiapkan kod tempatan ini.
6. Sebelum mencipta sumber remote, sahkan plan akaun itu Free. Cipta database dan Worker QA berasingan daripada Production untuk ujian sebenar; penciptaan/penerbitan remote memerlukan tindakan berasingan selepas akaun tersedia. Jangan mendakwa ujian lokal ialah bukti sumber Cloudflare remote.

Rujuk `infra/visitor-counter/` untuk kod Worker, schema, konfigurasi dan arahan ujian lokal. Database Production sebenar belum dicipta atau dipautkan dalam kod draf.

## Config awam dan pengasingan

Kawalan pengaktifan tambahan: `COUNTER_WRITES_ENABLED=true` sahaja membenarkan increment. Selainnya = baca sahaja; POST public/private ditolak 423 sebelum query D1, tanpa receipt atau penambahan. GET/OPTIONS kekal tersedia dan JSON jumlah kekal `{"value": integer}`. Header `X-MDEE-Counter-Active` didedahkan melalui CORS supaya frontend membaca readiness sebelum claim; sesi hanya disahkan selepas POST berjaya. Rekod localStorage tidak boleh dianggap bukti telah dikira sekadar kerana UUID disimpan.

Semasa persediaan Production nanti, write flag mesti false dan database baharu disahkan 0/receipt0 tanpa sebarang ujian POST Production. Ujian increment/dedup dan lock/unlock hanya menggunakan QA. Kelulusan pelan bukan izin mencipta sumber, push/merge/deploy atau mengaktifkan kiraan. Rujuk `docs/visitor-counter-rollback.md` untuk prosedur pemulihan tanpa reset jumlah atau menukar binding.
`asset/mdee-visit-counter-config.js` dimuat sebelum skrip kaunter. Config tracked kekal disabled dengan endpoint kosong sehingga Production berasingan disediakan dan diluluskan. Jangan masukkan token dalam config.

- QA: hanya halaman loopback localhost/127.0.0.1; Worker `mdee-visits-qa` dan database `mdee-visits-qa`. Miniflare lokal menggunakan origin/port berasingan.
- Production: hanya domain rasmi mdeelicious.com/www.mdeelicious.com; Worker dirancang `https://mdee-visits.mdeeliciousofficial.workers.dev`. URL dirancang bukan bukti sumber telah dicipta. Jangan guna endpoint/database QA pada Production atau import angka QA.
- Preview pihak ketiga/config salah tidak boleh mengaktifkan counter Production.
- Worker memerlukan `COUNTER_PUBLIC_ENABLED=true`, `COUNTER_ENVIRONMENT=qa|production`, `COUNTER_ALLOWED_ORIGINS` sebagai JSON array origin tepat, serta binding `DB` yang betul. QA hanya loopback; Production hanya domain rasmi. Tiada wildcard/path/query dalam origin.
- `COUNTER_PUBLIC_REQUESTS_PER_MINUTE` ialah had agregat best-effort per-isolate (1..1000, default 120), tanpa identiti/IP pelawat atau servis berbayar baharu. Ia bukan had global tegas.
- Secret `COUNTER_TOKEN` kekal untuk endpoint private `/total` dan `/visit`; browser tidak menerimanya. Logs/Traces kekal OFF.

## Kos dan penerbitan GitHub tanpa dashboard Vercel
Menghapuskan Function menghapuskan tambahan invokasi Functions kaunter, bukan jaminan seluruh bil hosting/build/static bandwidth Vercel sifar. Pelan/kontrak sedia ada tidak dapat disahkan tanpa pihak hosting; laporkan baki ketidakpastian ini tanpa meminta pemilik login Vercel lagi. Push masih boleh mencetus build/Preview. Jangan upgrade, memasukkan kad atau menambah subscription.

Dokumentasi Free yang disemak: Workers 100,000 requests/hari; D1 5 juta row read/hari, 100,000 row write/hari dan 5 GB storan akaun. Preflight, trigger/index, retry dan cleanup menggunakan sumber, jadi kuota bukan bilangan lawatan. Had Free boleh menjadikan kaunter tidak tersedia; jangan auto-upgrade atau reset jumlah.

Selepas QA/review dan kelulusan sumber Cloudflare Production berasingan: tetapkan endpoint awam Production (tiada secret), dapatkan izin push/Preview, kemudian buka PR khusus. Hanya selepas kelulusan Production, merge PR kaunter. GitHub App Vercel sedia ada boleh melakukan build/deploy tanpa login dashboard; semak GitHub checks/deployments environment Production dan kandungan/aset domain sebenar. Baseline branch v2 pada 29 Disember 2026 ialah `70668fedc04390b66ab946debeb3fe8a9326cc8c`, sepadan dengan ref GitHub semasa. Rekod Production vercel[bot] terdahulu ialah bukti integrasi sejarah, bukan pengesahan deployment/bil masa depan. Jika integrasi/build gagal, hubungi developer hosting, bukan mencipta projek baharu atau mengubah DNS/Vercel.

Cloudflare Free mempunyai kuota keras; ia bukan jaminan uptime atau data kekal selama-lamanya. Kekalkan database/binding yang sama, sediakan backup/eksport agregat dan jangan aktifkan plan berbayar. Jangan menafsir reset kuota harian sebagai reset jumlah lawatan.

## Ujian
- `npm test` dalam `infra/visitor-counter` menjalankan kesemua 43 ujian Node, termasuk regresi GET tanpa query tulis/cleanup dan cleanup hanya pada POST tanpa reset agregat. `python tests/counter_direct_e2e.py --out <FOLDER_QA_BAHARU>` menguji Chrome sebenar ke Worker/workerd dan D1 lokal pada port/origin berasingan, 18 paparan footer, satu increment sesi dan restart persistence. Gunakan folder output baharu supaya data ujian terdahulu tidak disangka kosong; tiada database remote disentuh.
- Untuk pengesahan no-referrer gunakan CDP `Network.requestWillBeSentExtraInfo` (header HTTP sebenar), bukan `requestWillBeSent` yang boleh memaparkan header provisional sebelum polisi digunakan.
- `node --test tests/counter-proxy.test.cjs`: regresi fixture proxy lama sahaja, bukan seni bina semasa.
- `node --test tests/counter-public-backend.test.mjs`: actual Worker/Miniflare/D1 untuk public CORS, pengasingan QA/Production, deduplication, persistence, auth private dan throttle.
- `python tests/counter_browser.py <folder-bukti>`: fixture API terkawal dan Chrome terasing. Menguji Home, Products, Our Story dan Contact pada desktop/telefon, refresh/navigation, tamat sesi, aktiviti, race dua tab, storan/locks disekat, API gagal dan GA ditolak. **Angka screenshot ialah fixture ujian, bukan jumlah lawatan sebenar.**
- Backend Worker diuji melalui Miniflare/workerd dengan D1 SQLite tempatan; ujian integration proxy sebenar turut meliputi increment atomik, idempotency, additive migration dan jumlah kekal selepas runtime dimulakan semula. Jalankan `node --test tests/counter-backend.test.mjs tests/counter-proxy.test.cjs tests/counter-integration.test.mjs` selepas `npm ci` dalam folder infra.
- Production Realtime/GA4 tidak disentuh dan tiada trafik ujian kaunter dihantar ke website live.

## Kelulusan yang masih diperlukan
1. Audit 29 Disember 2026: GET public QA berjaya, jumlah 3 dan activation false. Rekod 17 Disember mempunyai ujian public remote berjaya, tetapi ujian write remote tidak diulang untuk v2. Inventori Worker/D1 melalui connector memberikan 403; binding, secret, source deployed, logging dan pelan semasa belum disahkan semula. Jangan cipta QA pendua atau mendakwa local QA membuktikan keadaan akaun remote.
2. Kelulusan sumber Production berasingan dan pengesahan nama/UUID binding supaya bukan QA.
3. Kelulusan push/Preview berasingan dengan pendedahan kos build/static hosting sedia ada yang belum disahkan; tiada Vercel Function dan tidak meminta login Vercel semula.
4. Semakan Privacy Notice tambahan tentang kaunter, token pseudonim sementara dan localStorage.
5. Kelulusan penerbitan khusus untuk merge/deploy website live.

## Rujukan rasmi
- Cloudflare mengesyorkan route/custom domain untuk Production; workers.dev dimaksudkan bagi projek personal/hobi yang bukan business-critical. Penggunaan workers.dev untuk kaunter bukan kritikal mengelakkan perubahan DNS tetapi memerlukan penerimaan risiko ketersediaan/kesesuaian sebelum penerbitan. Tiada DNS diubah untuk menyelesaikan risiko ini.
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/d1/platform/pricing/
- https://developers.cloudflare.com/d1/best-practices/local-development/
- https://developers.cloudflare.com/workers/configuration/routing/workers-dev/
- https://vercel.com/docs/functions/usage-and-pricing
- https://vercel.com/docs/limits/fair-use-guidelines
