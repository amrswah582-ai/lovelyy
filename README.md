# Lovelyy — الهدية اللي مش هتترمي 🤍

موقع هدية (صور، أغاني، رسايل، تواريخ) مغلق بباسورد، مصمم ليُهدى لمن تحب.
يعمل بدون سيرفر (static) — يمكن نشره على GitHub Pages / Netlify / Vercel.

## كيف أصنع هديتي (نسخة خاصة بي)

1. **انسخ المشروع** — اضغط "Use this template" في GitHub (أو Fork).
2. **عدّل `assets/js/config.js`**:
   - `site.her` / `site.him` — أسماءكما.
   - `site.startDate` — أول يوم (YYYY-MM-DDTHH:MM:SS).
   - `password.sha256` — ولّد هاشاً جديداً من `tools/password.html`.
   - `password.hint` — تلميح للباسورد.
   - `story` — حكايتكم.
   - `photos` — صورك (ضعها في `assets/img/`).
   - `songs` — أغانيك (ضع mp3 في `assets/audio/`، أو سيب `src` فارغاً).
   - `notes` — رسايلك.
   - `dates` — تواريخكم المميزة.
3. **انشر** — فعّل GitHub Pages (Settings → Pages → branch `master` / root) أو ارفع إلى Netlify Drop.
4. **شارك الرابط** مع من تحب + الباسورد.

## هيكل المشروع

```
index.html            # الصفحة الرئيسية
assets/css/style.css  # التصميم
assets/js/config.js   # ⭐ كل التخصيص هنا
assets/js/app.js      # المنطق
assets/img/           # الصور
assets/audio/         # ملفات mp3 (اختياري)
tools/password.html   # أداة توليد هاش الباسورد
```

## ملاحظات

- البيانات اللي يضيفها المُشاهِد (صور/رسائل/…) تُحفظ على جهازه (IndexedDB) — لا تُرسل للخادم.
- لا حاجة لسيرفر أو قاعدة بيانات.
- متوافق مع الموبايل.

## الترخيص

للهدية والحب 🤍 — استخدمه بحرية.