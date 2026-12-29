> **Historical implementation/QA snapshot — not current execution instructions.**
> Current hosting is Cloudflare Workers Static Assets from `main`; the hosting Worker name remains `mdeelicious-website-staging`. Locked Production resources `mdee-visits` and D1 `mdee-visits-production` have already been prepared separately from QA, with verified aggregate 0 and receipts 0. Both public and write gates remain false; the frontend draft remains disabled with an empty endpoint.
> Do not repeat resource creation, import/reset QA, rotate credentials, or follow the historical Vercel/OAuth blocker statements below as current instructions. Confirm live bindings and flags using the operator final-alignment evidence before any future action. No publication or activation is approved by this document. Manifest commit fields identify review/provenance bases, not a committed integrated draft.

# Pemulihan dan pengaktifan kaunter — prosedur terkawal

## Skop dan kelulusan

Dokumen ini prosedur, bukan arahan untuk terus mengubah Production. Pembangunan/QA dibenarkan; penciptaan/ubah sumber Production, perubahan Secret Production, push/Preview, merge/deploy website dan pengaktifan pengiraan masing-masing memerlukan kelulusan khusus pemilik. Jangan ubah DNS, nameserver, GA4 atau konfigurasi Vercel. Kekalkan Workers/D1 Free; tiada upgrade atau kad.

## Suis dan kontrak yang mesti disahkan melalui QA

- `COUNTER_PUBLIC_ENABLED=true` membenarkan public API yang melepasi origin/config checks.
- **`COUNTER_WRITES_ENABLED=true` sahaja membenarkan increment.** Nilai lain atau tiada nilai = baca sahaja. Suis ini melindungi endpoint POST public dan private, bukan frontend sahaja.
- Semasa baca sahaja, GET jumlah dan preflight OPTIONS yang sah masih tersedia; POST increment ditolak **423** dengan body kosong sebelum sebarang query D1, receipt atau increment.
- Header `X-MDEE-Counter-Active` memberitahu frontend status true/false; ia mesti didedahkan melalui CORS. JSON jumlah kekal `{"value": integer}`.
- Frontend GET readiness sebelum claim baharu. Nilai GET sah boleh dipaparkan walaupun tidak aktif. Sesi hanya CONFIRMED selepas POST sah berjaya. Pending/uncertain bukan bukti telah dikira.
- Timeout/ralat selepas POST mungkin sudah commit: kekalkan UUID dan jangan cuba UUID baharu/retry secara membuta tuli. Penolakan terkunci yang jelas tidak boleh memakan sesi atau memadam rekod tab lain.
- Config frontend tracked kekal disabled/endpoint kosong sehingga pemasangan diluluskan.

## Sebelum pengaktifan pertama (selepas kelulusan pelaksanaan nanti)

1. Sahkan akaun Free, nama Worker dan **UUID D1 binding**, bukan label environment sahaja. Production yang dirancang ialah `mdee-visits` → `mdee-visits-production`, bukan QA.
2. Gunakan database baharu dan schema additive. Sahkan jumlah **0** dan receipt **0** melalui bacaan sebenar; jangan import angka/receipt QA, menjalankan reset atau memadam data bagi membuat ujian kelihatan lulus.
3. Kekalkan `COUNTER_WRITES_ENABLED=false`. Ujian POST/increment/deduplication hanya di QA. Production hanya GET, OPTIONS/CORS dan penolakan origin menggunakan request bukan POST.
4. Selepas kelulusan push/Preview dan merge yang berasingan, terbitkan frontend melalui integrasi GitHub sedia ada. Jangan menganggap merge atau kejayaan Preview sebagai bukti Production; semak status deployment Production, SHA dan aset domain sebenar. Tiada login Vercel diperlukan jika integrasi sedia ada masih berfungsi; kos/kontrak hosting sedia ada tidak dijamin sifar.
5. Sahkan frontend masih baca sahaja, tiada claim sesi sebelum aktif, paparan maroon/krim dan GA4 kekal. Jangan menekan CTA pembelian/WhatsApp sebenar semasa ujian.
6. Selepas pemilik meluluskan pengaktifan, barulah buka write flag. Rekod masa dan versi pengaktifan. Pelayar yang sedang terbuka menemui status melalui readiness/lifecycle/aktiviti yang ditetapkan, bukan busy polling. Lawatan bukan individu unik atau jumlah GA4 sejarah.

## Hentikan penambahan tanpa kehilangan jumlah

Apabila masalah dilaporkan:

1. Rekod Worker, versi, database name/UUID, masa dan simptom; jangan tulis Secret, cookies atau token dalam laporan/screenshot.
2. Dengan kelulusan tindakan yang diperlukan, set **`COUNTER_WRITES_ENABLED=false`** pada Worker sasaran yang betul. Jangan sentuh DB binding atau schema.
3. Baca semula nilai config/versi aktif. GET mesti kekal memulangkan jumlah terakhir dan header inactive. Perubahan deployment/config mungkin mengambil masa untuk seragam: dalam QA, satu GET sudah inactive sedangkan OPTIONS berikutnya masih active. Jangan anggap satu respons inactive sebagai bukti semua edge sudah bertukar; ulang bacaan GET/OPTIONS tanpa POST sehingga beberapa sampel berturutan konsisten. Kiraan mungkin masih diterima pada edge lama semasa peralihan. Di Production jangan menguji POST untuk membuktikan lock; gunakan bukti QA, config dan source yang sepadan. Simpan bacaan jumlah sebelum/selepas.
4. Jika insiden memerlukan menutup semua akses awam, set juga **`COUNTER_PUBLIC_ENABLED=false`** setelah diluluskan. Ini menyebabkan public API unavailable; frontend mesti memaparkan status unavailable atau nilai terakhir disahkan, bukan angka sifar rekaan.
5. Jangan ubah/memadam aggregate, receipts, database, secret atau GA4 sebagai jalan pintas pemulihan. Pembersihan receipt berjadual logik asal tidak sama dengan reset jumlah.

## Pemulihan kod dan paparan

- Utamakan versi Worker **yang telah lulus QA dan memahami write gate**. Jangan rollback terus kepada versi lama tanpa gate sambil public API masih terbuka: versi lama boleh mengabaikan `COUNTER_WRITES_ENABLED=false` dan menerima POST.
- Jika versi lama tanpa gate benar-benar diperlukan, public API mesti ditutup terlebih dahulu; jangan membuka semula sehingga QA/semakan selesai dan pemilik meluluskan. Pastikan endpoint private juga tidak boleh menyebabkan perubahan yang tidak diluluskan.
- Kekalkan database/binding yang sama semasa versi Worker ditukar. Menggantikan database dengan yang kosong menghilangkan kesinambungan jumlah dan bukan rollback yang selamat.
- Untuk mengundurkan paparan website, gunakan perubahan config/revert **PR kaunter sahaja** melalui GitHub selepas kelulusan. Jangan force-push, reset main atau mengundurkan PR lain. GA4, katalog, footer asal, telefon dan logo dilindungi.
- Sebelum perubahan backend selepas pelancaran, ambil eksport/sandaran D1 melalui kaedah akaun yang telah disahkan dan dibenarkan; simpan secara peribadi di luar repo, semak checksum dan jumlah. Jangan menyimpan token dalam sandaran source. Pemulihan daripada sandaran memerlukan kelulusan serta semakan supaya lawatan selepas masa backup tidak hilang atau dikira dua kali.

## Buka semula selepas pemulihan

1. Reproduksi masalah dan buktikan fix di QA: baca sahaja tiada receipt/increment, GET-active kemudian lock sebelum POST, active increment/dedup, sesi hanya confirmed selepas ack, ambiguous POST tidak direplay membuta tuli, restart/pause tidak reset data, GA4 tidak berubah.
2. Semak source/versi aktif, origin tepat, Secret kekal private, logging OFF, binding D1 asal serta jumlah. Jangan meminta atau memaparkan nilai Secret.
3. Dapatkan kelulusan khusus sebelum mengaktifkan semula. Rekod bacaan authoritative sebelum/selepas dan had ujian. CORS/throttle bukan jaminan anti-bot atau had global.

## Batas

Data remote QA sedia ada tidak direset kepada 0. Keperluan database baharu 0 dibuktikan menggunakan D1 tempatan terasing semasa pembangunan dan nanti melalui bacaan database Production baharu, hanya selepas sumber itu dibenarkan. Pelan ini tidak mewujudkan sumber Production, menjalankan POST Production atau menjamin bil hosting Vercel sifar.
