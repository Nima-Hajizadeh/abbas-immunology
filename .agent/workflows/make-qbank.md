---
description: تولید ۲۰۰ تست سخت و مفهومی برای یک فصل در ۱۰ دسته ۲۰ تایی با covered.log، اعتبارسنجی، بیلد qbank.pdf و سینک وب
---

# ورک‌فلو `/make-qbank` — موتور تولید ۲۰۰ تست سخت و مفهومی فصل

این ورک‌فلو تولید استاندارد ۲۰۰ تست مفهومی و غیرحفظی برای فصل `X` (`chXX`) را مطابق `RULES.md` هدایت می‌کند.

## ۱. آماده‌سازی و بررسی پوشش قبلی
1. شماره فصل هدف `X` (`chXX`) را مشخص کن.
2. فایل `content/chapters/chXX/full.md` و در صورت نیاز `source-book/extracted/chXX-text.md` و `data/molecules-db.json` را مرور کن.
3. فایل‌های `data/qbank/chXX.json` و `data/qbank/chXX-covered.log` را بررسی کن تا در صورت ادامه کار از وسط دسته‌ها، هیچ مفهومی تکرار نشود.

## ۲. تولید ۱۰ دسته ۲۰ تایی (Batching الزامی)
تست‌ها را دقیقاً در **۱۰ دسته ۲۰ تایی** (مجموع دقیقاً ۲۰۰ تست: `abbas_chXX_q001` تا `abbas_chXX_q200`) تولید کن و پس از هر دسته، مفاهیم پوشش‌داده‌شده را در `data/qbank/chXX-covered.log` ثبت کن:
- **توزیع اجباری کل فصل:**
  - `clinical`: دقیقاً **۶۰ تست** (۳۰٪) — سناریوهای بالینی، نقص‌های ایمنی ژنتیکی، داروهای بیولوژیک
  - `experimental`: دقیقاً **۶۰ تست** (۳۰٪) — آزمایش‌های فکری، Knockout/Knock-in، پیش‌بینی پیامد مداخلات
  - `conceptual`: دقیقاً **۵۰ تست** (۲۵٪) — تله‌های مفهومی، تمایزهای ظریف و مقایسه‌ای
  - `data_analysis`: دقیقاً **۳۰ تست** (۱۵٪) — تحلیل داده، فلوسیتومتری، نمودار و جداول ابولعباس
- **اسکیمای الزامی هر تست:**
  - `id` (`abbas_chXX_qNNN`)
  - `subtopic` (نام زیرمبحث فصل)
  - `type` (`clinical | experimental | conceptual | data_analysis`)
  - `difficulty` (`hard | very_hard`)
  - `stem` (سوال دقیق و غیرحفظی با حفظ اصطلاحات انگلیسی بدون کادر خاکستری)
  - `options` (`{ "A": "...", "B": "...", "C": "...", "D": "..." }`)
  - `correct` (`A | B | C | D`)
  - `explanation` (پاسخ تشریحی علمی عمیق)
  - `distractor_notes` (دقیقاً ۳ کلید غلط، هر کدام یک جمله علمی دقیق)
  - `abbas_ref` (مثلاً `Chapter X, Pages Y-Z / Fig. X.W`)
  - `related_molecules` (آرایه‌ای از `id`های معتبر در `data/molecules-db.json`)

## ۳. اعتبارسنجی، بیلد PDF و کامپایلر وب
// turbo
1. اجرای اعتبارسنجی سخت‌گیرانه QBank (باید ۰ خطا و ۰ هشدار بدهد):
   ```bash
   .venv/bin/python scripts/validate_qbank.py --chapter X
   ```
// turbo
2. بیلد دفترچه ۲۰۰ تستی دانشگاهی (`dist-pdf/chXX/qbank.pdf`):
   ```bash
   .venv/bin/python scripts/build_pdf.py --chapter X --only qbank
   ```
// turbo
3. اجرای کامپایلر وب جهت به‌روزرسانی `qbank/chXX.json`، `search-index.json` و `manifest.json`:
   ```bash
   .venv/bin/python scripts/sync_web_data.py
   .venv/bin/python scripts/verify_web_compile.py
   ```
4. گزارش آمار نهایی تست‌ها (توزیع ۴ تیپ، سطح سختی، تعداد صفحات `qbank.pdf` و وضعیت سینک وب) را ارائه کن.
