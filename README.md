# سيرفر PrivateIF

سيرفر ألعاب أونلاين على Cloudflare: غرف، حسابات بالاسم والباسورد، حفظ لكل لعبة، دردشة، ولوحة أدمن للموقع.
نسخة منفصلة تماماً عن سيرفر بيلي: حساباتها وغرفها تبدأ من الصفر.

- اسم الـWorker: `privateif` (Cloudflare يقبل حروف صغيرة بس)
- الرابط بعد النشر: `https://privateif.<اسم-حسابك>.workers.dev`
- اسم الموقع الافتراضي: «صندوق الاستثمارات الخاصة» / Private Investment Fund (تقدر تغيره من لوحة الأدمن)

---

## الملفات

الألعاب والسيرفر في ريبو مشترك: `AKhWorkshop/websiteGames-Common`. وهذا الريبو فيه هوية الصندوق بس.

| الملف | وش هو |
| --- | --- |
| `site.json` | اسم الموقع بالعربي والإنقليزي، وتبديل الألوان |
| `logo.svg` و`logo-dark.svg` | الشعار في أعلى الصفحة، وفي بطاقة الدخول |
| `public/` | ملفات تخص هذا الموقع، وتغلب المشترك لو تشابه الاسم |
| `games.json` | رقم نسخة الألعاب المستخدمة. تغييره هو اللي يحدّث الألعاب في الموقع |
| `build.mjs` | يسحب الألعاب ويجمع الموقع في `dist/` (يشتغل لحاله وقت النشر) |
| `wrangler.toml` | إعدادات Cloudflare |

للتجربة على الجهاز: خل مجلد `websiteGames-Common` جنب هذا المجلد، وشغّل `npx wrangler dev`.

---

## الخطوات

### 1. ريبو جديد في GitHub
1. في GitHub سو ريبو جديد باسم `PrivateIF` (Public أو Private، الاثنين يشتغلون).
2. في GitHub Desktop: **File ← Clone repository** ونزّله على جهازك.
3. فك الزيب، وانسخ **محتوى** مجلد `privateinvesmentfund` داخل مجلد الريبو. لازم `wrangler.toml` يكون في أول الريبو، مو داخل مجلد ثاني.
4. **Commit** وبعدها **Push**.

> لو سميت الريبو اسم ثاني، افتح `wrangler.toml` وغيّر سطر `GITHUB_REPO` لـ `AKhWorkshop/<اسم الريبو>`.

### 2. Cloudflare
1. ادخل لوحة Cloudflare ← **Workers & Pages** ← **Create** ← **Import a repository**.
2. اختر الريبو `PrivateIF` واضغط **Deploy**. الاسم ياخذه من `wrangler.toml`.
3. لما يخلص، افتح الـWorker ← **Settings** ← **Variables and Secrets** وأضف:
   - `ADMIN_PASS` نوعه **Secret**: باسورد حساب الأدمن (اسم الحساب `admin`).
   - `GITHUB_TOKEN` نوعه **Secret** (اختياري): يحتاجه زر الحفظ في لوحة الأدمن عشان يكتب على الريبو. سوّه من GitHub: **Settings ← Developer settings ← Fine-grained tokens**، للريبو `PrivateIF` بس، وصلاحية **Contents: Read and write**.
4. بعد ما تضيفهم، سو **Deploy** مرة ثانية (أو أي Push) عشان يقراهم.

### 3. جرّب
1. افتح `https://privateif.<اسم-حسابك>.workers.dev`. لازم تطلع صفحة الموقع.
2. سجّل دخول باسم `admin` والباسورد اللي حطيته في `ADMIN_PASS`.
3. من لوحة الأدمن غيّر الاسم والألوان لو تبي، واضغط **احفظ الموقع**.

### 4. إضافة لعبة
1. حط ملفات اللعبة في الريبو المشترك `public/<اسم-اللعبة>/`، وارفعها، ثم حط رقم النسخة الجديد في `games.json` هنا وارفعه.
2. من لوحة الأدمن: **+ لعبة**، واكتب:
   - المعرف: `baloot`
   - المسار: `baloot/`
   - الاسم والوصف بالعربي والإنقليزي
   - علّم «فيها أونلاين» لو اللعبة فيها غرف
3. **احفظ الموقع**.

### 5. ربط اللعبة بالأونلاين
داخل اللعبة:

```html
<script src="../net.js"></script>
<script type="module">
  const room = await GameNet.join({
    server: location.origin,   // نفس السيرفر
    game: "baloot",            // اسم اللعبة (حروف وأرقام و - _ ، 32 حرف بالكثير)
    name: "Player",
  });
  room.on("msg", (d, from) => { /* رسالة من لاعب */ });
  room.send({ card: "A♠" });
</script>
```

باقي الأوامر (الحالة المشتركة، الحفظ، كود النقل) مشروحة في أول ملف `public/net.js`.

---

## قواعد مهمة
- **ولا مفتاح أو توكن ينحط في كود اللعبة أو في الريبو.** المفاتيح مكانها Cloudflare ← Variables and Secrets بس.
- `GITHUB_REPO` موجود في `wrangler.toml` تحت `[vars]` عشان النشر ما يمسحه. هو اسم الريبو بس، مو مفتاح.
- لا تغيّر أسماء الـ Durable Objects ولا الـ migrations في `wrangler.toml`، وإلا تضيع الحسابات والغرف.
- الخطة المجانية في Cloudflare تكفي (قواعد البيانات من نوع SQLite).

## التجربة على جهازك (اختياري)
```
npm install
echo ADMIN_PASS="test" > .dev.vars
npx wrangler dev
```
بعدها افتح `http://localhost:8787`. ملف `.dev.vars` ما ينرفع (موجود في `.gitignore`).
