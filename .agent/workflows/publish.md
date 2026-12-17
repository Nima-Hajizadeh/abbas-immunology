---
description: کامپایل وب، تست تایپ و بیلد پروداکشن، به‌روزرسانی PDFها، کامیت و پوش به main، دیپلوی GitHub Pages، رصد gh run watch و تست لینک زنده
---

# ورک‌فلو `/publish` — انتشار ایمن و تأییدشده روی GitHub Pages

این ورک‌فلو فرآیند کامل آماده‌سازی، بیلد، انتشار و تست سلامت نسخه زنده آنلاین را انجام می‌دهد.

## ۱. به‌روزرسانی داده‌ها، PDFها (با آپلود در GitHub Releases) و کامپایلر وب
1. در صورت ویرایش هر فصل یا بانک تست، ابتدا PDFهای بهینه و کم‌حجم‌شده را با `.venv/bin/python scripts/build_pdf.py --chapter X` (یا `--all`) به‌روز کن.
2. آپلود PDFها در GitHub Release (`pdfs-latest`) برای دانلود مستقیم جریانی با هدر `Content-Disposition: attachment` و آپدیت خودکار `data/pdf-releases.json`:
   ```bash
   export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
   .venv/bin/python scripts/publish_pdf_releases.py
   ```
// turbo
3. اجرای کامپایلر وب و تأیید سلامت خروجی‌ها:
   ```bash
   .venv/bin/python scripts/sync_web_data.py
   .venv/bin/python scripts/verify_web_compile.py
   ```

## ۲. بررسی تایپ‌ها و بیلد پروداکشن
// turbo
1. اجرای TypeScript Check و بیلد نهایی:
   ```bash
   export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
   cd web && npx tsc --noEmit && npm run build
   ```
2. بررسی سلامت مانیفست PWA (`web/dist/manifest.webmanifest`) و Service Worker (`web/dist/sw.js`) و نبود خطا.

## ۳. کنترل `.gitignore`، کامیت و Push روی `main`
1. با `git status` مطمئن شو فایل‌های ایگنورشده (`source-book/abbas-original.pdf`، `source-book/extracted/`، `.venv/`، `web/node_modules/`، اسکرین‌شات‌های موقت) در استیج نباشند.
2. تغییرات را با پیام کامیت توصیفی کامیت کرده و روی `origin/main` پوش کن:
   ```bash
   git add .
   git commit -m "Publish updates to Abbas Immunology PWA"
   git push origin main
   ```

## ۴. دیپلوی GitHub Pages و رصد اکشن (`gh run watch`)
// turbo
1. اجرای اسکریپت دیپلوی به شاخه `gh-pages` (و رصد پایان موفق اکشن `pages-build-deployment` در GitHub):
   ```bash
   export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
   .venv/bin/python scripts/deploy_pages.py
   sleep 4
   RUN_ID=$(gh run list --limit 1 --json databaseId --jq '.[0].databaseId')
   gh run watch "$RUN_ID" --exit-status
   ```

## ۵. گیت کنترل نهایی روی لینک زنده
// turbo
1. اجرای ممیزی Playwright روی لینک آنلاین `https://nima-hajizadeh.github.io/abbas-immunology/` (صفر خطای کنسول، صفر 404، رجیستر Service Worker، سلامت فصل‌ها، جستجو و دانلود PDF):
   ```bash
   .venv/bin/python scripts/qa_e2e.py --live-url "https://nima-hajizadeh.github.io/abbas-immunology/"
   ```
2. در صورت موفقیت کامل، لینک زنده را در مرورگر سیستم باز کن (`open "https://nima-hajizadeh.github.io/abbas-immunology/"`) و گزارش انتشار را ارائه کن.
