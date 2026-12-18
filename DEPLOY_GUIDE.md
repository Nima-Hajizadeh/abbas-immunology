# راهنمای اجرای محلی و انتشار آنلاین وب‌سایت جزوه ایمونولوژی

وب‌سایت تولیدشده در پوشه `build/web/` به‌صورت **۱۰۰٪ استاتیک** (بدون نیاز به سرور یا دیتابیس) ساخته می‌شود و همراه با هر بار اجرای اسکریپت زیر، هر ۴ خروجی (`LaTeX`، `PDF`، `Word` و `Web`) هم‌زمان به‌روزرسانی می‌شوند:

```bash
python3 scripts/build_all.py
```

---

## ۱. پیش‌نمایش محلی روی سیستم خودتان

### روش سریع (پیشنهادی — با سرور محلی پایتون)
در ترمینال داخل پوشه پروژه این دستور را اجرا کنید:

```bash
python3 -m http.server 8080 --directory build/web
```

سپس در مرورگر آدرس زیر را باز کنید:
- `http://localhost:8080`

### روش آفلاین بدون ترمینال
می‌توانید مستقیماً فایل `build/web/index.html` را در مرورگر (Chrome / Safari / Edge / Firefox) باز کنید. فونت فارسی `Vazirmatn`، نمودارهای برداری و جستجوی آنی به‌صورت آفلاین هم کار می‌کنند.

---

## ۲. انتشار رایگان و خودکار روی GitHub Pages

فایل ورک‌فلوی آماده در `.github/workflows/deploy.yml` ساخته شده است. کافی است یک بار این مراحل را انجام دهید:

1. **تنظیمات مخزن در GitHub:**
   - وارد مخزن پروژه در GitHub شوید ← تب **Settings** ← بخش **Pages** در منوی سمت چپ.
   - در قسمت **Build and deployment → Source** گزینه **GitHub Actions** را انتخاب کنید.
2. **انتشار یا به‌روزرسانی جزوه:**
   - هر زمان صفحات جدیدی اضافه کردید و `python3 scripts/build_all.py` را اجرا کردید، تغییرات را پوش کنید:
     ```bash
     git add build/web source_pages project_state assets/diagrams .github/workflows/deploy.yml
     git commit -m "Update immunology notes and web build"
     git push origin main
     ```
3. **مشاهده لینک زنده:**
   - پس از حدود ۱ دقیقه در تب **Actions** ورک‌فلو سبز می‌شود و سایت روی آدرس زیر در دسترس است:
     `https://<username>.github.io/<repo-name>/`

*(تمام مسیرهای CSS، JS، فونت‌ها، نمودارها و دکمه‌های دانلود PDF/Word به‌صورت نسبی تنظیم شده‌اند، بنابراین در زیرمسیر GitHub Pages هم بدون مشکل کار می‌کنند.)*

---

## ۳. گزینه جایگزین: انتشار رایگان روی Cloudflare Pages (دسترسی سریع‌تر و دامنه اختصاصی)

اگر مایل به دسترسی سریع‌تر یا اتصال دامنه شخصی هستید:
1. وارد [Cloudflare Dashboard](https://dash.cloudflare.com/) ← بخش **Workers & Pages** ← **Create** ← **Pages** شوید.
2. مخزن GitHub خود را متصل کنید (یا پوشه `build/web` را مستقیماً با **Direct Upload** آپلود کنید).
3. در تنظیمات بیلد Git:
   - **Build command:** خالی بگذارید
   - **Build output directory:** `build/web`
4. روی **Save and Deploy** کلیک کنید تا لینک `.pages.dev` آماده شود.
