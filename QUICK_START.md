# ⚡ Quick Start Guide - PROJECT_ART

## 🎯 เริ่มต้นใช้งานโปรเจค

### 📦 สิ่งที่ต้องมี
- Node.js 20.9+ (Frontend — Next.js 16 requires it; CI uses Node 26)
- Python 3.14 (Backend — matches Render and CI)
- Git

---

## 🚀 Setup โปรเจค

### 1. Clone Repository
```bash
git clone https://github.com/ARTTT31/PROJECT_ART.git
cd PROJECT_ART
```

### 2. Setup Backend
```bash
cd backend

# สร้าง virtual environment
python -m venv venv

# Activate (Windows)
venv\Scripts\activate

# Activate (Linux/Mac)
source venv/bin/activate

# ติดตั้ง dependencies
pip install -r requirements.txt

# สร้าง .env file
cp .env.example .env
# แก้ไข .env ตามต้องการ

# รัน backend
python -m app.main
```

Backend จะรันที่: http://localhost:8080

### 3. Setup Frontend
```bash
cd frontend

# ติดตั้ง dependencies
npm install

# สร้าง .env.local
cp .env.example .env.local
# แก้ไข environment variables

# รัน development server
npm run dev
```

Frontend จะรันที่: http://localhost:3000

---

## 🧪 ทดสอบ APIs

### Test Oil Prices API
```bash
# ใช้ Python script
python backend/scripts/checks/check_oil_prices.py

# หรือใช้ curl
curl "http://localhost:8080/api/v1/oil-prices/health"
```

---

## 🔧 Configuration

### Backend Environment Variables (`.env`)
```env
# Database
DATABASE_URL=sqlite:///./art_workspace.db

# Security
SECRET_KEY=your-secret-key-here-minimum-32-characters
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30

# CORS
CORS_ORIGINS=http://localhost:3000,http://localhost:3001

```

### Frontend Environment Variables (`.env.local`)
```env
# API URL
NEXT_PUBLIC_API_URL=http://localhost:8080
```

---

## 📚 การแก้ไขและ Commit

### วิธีที่ 1: Auto-commit Script (แนะนำ)

**Windows PowerShell:**
```powershell
# Auto-commit with generated message
.\scripts\auto-commit-docs.ps1

# Custom message
.\scripts\auto-commit-docs.ps1 "fix: update dashboard widgets"
```

**Windows CMD:**
```cmd
scripts\auto-commit-docs.bat
```

**Linux/macOS:**
```bash
chmod +x scripts/auto-commit-docs.sh
./scripts/auto-commit-docs.sh "fix: update something"
```

### วิธีที่ 2: Manual Git

```bash
# Stage changes
git add .

# Commit
git commit -m "feat: add new feature"

# Push
git push origin main
```

---

## 🌐 Deployment

### Deploy Backend (Render)
1. Push to GitHub (triggers auto-deploy)
2. Monitor: https://dashboard.render.com
3. Check logs for errors

### Deploy Frontend (Vercel)
1. Push to GitHub (triggers auto-deploy)
2. Monitor: https://vercel.com/dashboard
3. Check deployment status

---

## 📋 Common Commands

### Backend
```bash
# Run server
python -m app.main

# Run with auto-reload
uvicorn app.main:app --reload --host 0.0.0.0 --port 8080

# Run tests (if available)
pytest

# Lint
flake8 backend/
```

### Frontend
```bash
# Development
npm run dev

# Build
npm run build

# Start production
npm run start

# Lint
npm run lint

# Format
npm run format
```

---

## 🐛 Troubleshooting

### Backend ไม่สามารถรันได้
```bash
# ตรวจสอบ Python version
python --version  # ต้อง 3.14

# ติดตั้ง dependencies ใหม่
pip install -r requirements.txt --upgrade

# ตรวจสอบ .env file
cat .env  # หรือ type .env (Windows)
```

### Frontend ไม่สามารถรันได้
```bash
# ตรวจสอบ Node version
node --version  # ต้อง 20.9+

# ลบ node_modules และติดตั้งใหม่
rm -rf node_modules
npm install

# Clear cache
npm cache clean --force
```

### Oil Prices Widget แสดง Stale Data
- นี่เป็นเรื่องปกติเมื่อผู้ให้บริการราคาน้ำมัน (Bangchak) ช้าหรือล่ม
- แบ็กเอนด์จะเสิร์ฟข้อมูลเก่าจาก cache พร้อมธง `is_stale: true` แทนการปล่อยการ์ดว่าง
- Widget จะ auto-refresh ทุก 5 นาที
- ข้อมูล stale ดีกว่าไม่มีข้อมูล

---

## 📖 Documentation

### Setup & Guides
- **Quick Reference:** `docs/setup/quick-reference.md`
- **Login System:** `docs/setup/login-system.md`
- **Migration & Deployment:** `docs/setup/migration-deployment.md`
- **Oil Prices Troubleshooting:** `docs/setup/OIL_PRICES_TROUBLESHOOTING.md`
- **Scripts Documentation:** `scripts/README.md`

---

## 🔗 Important URLs

| Service | URL |
|---------|-----|
| **Backend (Local)** | http://localhost:8080 |
| **Frontend (Local)** | http://localhost:3000 |
| **Backend API Docs** | http://localhost:8080/docs |
| **Backend (Production)** | ตั้งค่าจาก deployment environment ของคุณ |
| **Frontend (Production)** | ตั้งค่าจาก deployment environment ของคุณ |
| **Render Dashboard** | https://dashboard.render.com |
| **Vercel Dashboard** | https://vercel.com/dashboard |
| **GitHub Repo** | https://github.com/ARTTT31/PROJECT_ART |

---

## 🎓 Development Workflow

### 1. Create Feature Branch
```bash
git checkout -b feature/new-feature
```

### 2. Make Changes
```bash
# Edit files
# Test locally
```

### 3. Commit Changes
```bash
# Use auto-commit script
.\scripts\auto-commit-docs.ps1 "feat: add new feature"

# Or manual
git add .
git commit -m "feat: add new feature"
```

### 4. Push and Deploy
```bash
git push origin feature/new-feature

# Or merge to main for auto-deploy
git checkout main
git merge feature/new-feature
git push origin main
```

---

## 💡 Pro Tips

### Tip 1: Use Scripts
ใช้ auto-commit scripts จะช่วยประหยัดเวลาและสร้าง consistent commit messages

### Tip 2: Test Before Deploy
รัน test scripts ก่อน push เสมอ:
```bash
python backend/scripts/checks/check_oil_prices.py
```

### Tip 3: Monitor Logs
เปิด backend logs และ browser console เพื่อจับ bugs ได้เร็ว

### Tip 4: Use Health Checks
เช็ค health endpoints ก่อนรัน frontend:
```bash
curl http://localhost:8080/health
curl http://localhost:8080/api/v1/oil-prices/health
```

### Tip 5: Read Documentation
มี documentation ครบถ้วนใน `docs/` - อ่านก่อนถาม!

---

## 🆘 Need Help?

1. **Check Documentation:** ดู `docs/` folder
2. **Run Test Scripts:** ใช้ scripts ใน `backend/scripts/`
3. **Check Logs:** Backend logs และ browser console
4. **Review Code:** อ่าน comments ในโค้ด
5. **Ask Questions:** สร้าง GitHub issue

---

## ✨ Key Features

✅ **Dashboard** - หน้าหลักพร้อมวิดเจ็ตที่ปรับแต่งและจัดเรียงได้
✅ **Oil Prices Widget** - แสดงราคาน้ำมันจาก Bangchak (ผ่าน backend, มี cache + fallback)
✅ **Weather & AQI Widget** - สภาพอากาศและค่าฝุ่น PM 2.5 แบบ real-time
✅ **Holiday Widget** - ปฏิทินวันหยุดนักขัตฤกษ์ไทย (ปีปัจจุบัน dynamic)
✅ **QR Code Widget** - สร้าง QR Code และ barcode
✅ **Quick Notes / To-do Widget** - จดรายการที่ต้องทำวันนี้ ติ๊กเสร็จแล้วบันทึกอัตโนมัติ
✅ **Price Calculator Widget** - คิดราคาขายหลังหักส่วนลด พร้อมกำไรและเปอร์เซ็นต์
✅ **Market Widget** - อัตราแลกเปลี่ยน ราคาทองคำแท่ง ดัชนี SET และกราฟแท่งเทียน
✅ **Finance Widget** - บันทึกรายรับ–รายจ่ายวันนี้ พร้อมยอดคงเหลือ, แก้ไข/ลงรายการย้อนหลัง, หมวดหมู่, งบรายเดือน, และหน้าภาพรวมรายเดือน/6 เดือนล่าสุด/ส่งออก CSV
✅ **Watchlist Widget** - ติดตามหุ้น คริปโต หรือค่าเงินพร้อมราคาล่าสุด
✅ **Currency Converter Widget** - แปลงสกุลเงินด้วยอัตราอ้างอิงรายวัน
✅ **Quick Links** - ลิงก์ด่วนในแถบเมนูด้านข้าง ตั้งค่าได้ที่หน้าโปรไฟล์
✅ **Notification Bell** - แจ้งเตือนอัตโนมัติ (วันหยุด, สภาพอากาศ, ราคาน้ำมัน, คำขอสมัครสำหรับแอดมิน)
✅ **Profile Page** - แก้ไขชื่อ, อีเมล, รหัสผ่าน, Quick Links, เมนูหลัก และ branding ส่วนตัว
✅ **Admin Console (`/admin`)** - จัดการผู้ใช้ คำขอสมัคร และสิทธิ์การเข้าถึง
✅ **Audit Log (`/audit`)** - ประวัติกิจกรรมทั้งหมดสำหรับผู้ดูแลระบบ
✅ **Auto-commit Scripts** - Commit อัตโนมัติ (Bash, Batch, PowerShell)
✅ **Health Check Endpoints** - ตรวจสอบ API status
✅ **Graceful Fallbacks** - ระบบทำงานต่อได้แม้ API ล่ม
✅ **Thai/English UI** - สลับภาษาไทย/อังกฤษได้ พร้อมตัวคุม `check:i18n`

---

## 🖥️ UI Components Overview

### Layout
- **Header** — แถบบนสุด แสดงชื่อหน้า, breadcrumb, นาฬิกา, และกระดิ่งแจ้งเตือน
- **Sidebar** — เมนูด้านข้าง แสดงเมนูหลักและ Quick Links (ปรับได้ที่โปรไฟล์)

### Pages
| หน้า | URL | คำอธิบาย |
|------|-----|----------|
| Login | `/login` | หน้าเข้าสู่ระบบด้วยอีเมลและรหัสผ่าน |
| Register | `/register` | สมัครสมาชิกตามโหมดที่ผู้ดูแลตั้งไว้ |
| Verify Email | `/verify-email` | ยืนยันอีเมลหลังสมัครสมาชิก |
| Forgot / Reset Password | `/forgot-password`, `/reset-password` | ขอลิงก์รีเซ็ตรหัสผ่านและตั้งรหัสผ่านใหม่ด้วยตนเอง |
| Dashboard | `/dashboard` | หน้าหลักพร้อมวิดเจ็ต drag-and-drop |
| Profile | `/profile` | ตั้งค่าข้อมูลส่วนตัว, 2FA, รหัสผ่าน, Quick Links, เมนูหลัก, branding |
| Notifications | `/notifications` | ศูนย์รวมประวัติการแจ้งเตือนทั้งหมด |
| Admin | `/admin` | จัดการผู้ใช้ คำขอสมัคร และนโยบายการสมัคร (แอดมินเท่านั้น) |
| Audit | `/audit` | ค้นหา/กรองบันทึกกิจกรรม (แอดมินเท่านั้น) |
| Camera | `/camera` | มอนิเตอร์กล้อง CCTV ตามสิทธิ์ที่ได้รับ |
| Share Target | `/share-target` | กล่องรับลิงก์/ข้อความที่แชร์มาจากแอปอื่น (PWA) |

### Widgets (Dashboard)
| Widget | ขนาด (S/M/L) | ข้อมูลจาก |
|--------|-------------|----------|
| โน้ตด่วน / To-do วันนี้ | S/M/L | backend (`user_quick_notes`) |
| คิดราคา / กำไร | S/M/L | client-side |
| โฟกัส & จับเวลา | S/M/L | client-side (Pomodoro) |
| ปฏิทิน & ตารางนัดหมาย | S/M/L | backend (`/planner/holidays` + `user_reminders`) |
| ค่าเงิน · ทอง · SET | S/M/L | Frankfurter, Thai Gold API, Yahoo Finance (ผ่าน backend) |
| รายรับ – รายจ่ายวันนี้ | S/M/L | backend (`finance_entries`) + งบรายเดือน, หมวดหมู่, ภาพรวมรายเดือน, ส่งออก CSV |
| รายการติดตาม | S/M/L | backend (`user_watchlist`) + Yahoo Finance quotes |
| แปลงสกุลเงิน | S/M/L | Frankfurter (ผ่าน backend) |
| วันหยุดนักขัตฤกษ์ | S/M/L | `/planner/holidays` + วันหยุดไทยที่มากับระบบ |
| สภาพอากาศ & PM 2.5 | S/M/L | open-meteo.com / MET Norway |
| ราคาน้ำมัน | S/M/L | Bangchak API (ผ่าน backend) |
| คำนวณค่าน้ำมัน | S/M/L | client-side + ประวัติบันทึกผ่าน `/profile/fuel-history` (`users.fuel_history`) |
| ผลพรีเมียร์ลีก | S/M/L | Premier League scores/standings (ผ่าน backend) |
| สร้าง QR Code | S/M/L | client-side |

---

## 🔄 Recent Changes (UI)

### สิ่งที่ถูกลบออก (cleanup)
- ลบ badge "วิดเจ็ตเปิดใช้งาน X/X ตัว" ออกจาก dashboard
- ลบชื่อผู้ใช้และตำแหน่งออกจาก header
- ลบวันที่และข้อความต้อนรับออกจาก dashboard hero
- ลบ status dot สีข้างไอคอน Quick Links
- ลบ gradient สีม่วง-น้ำเงินออกจาก profile banner
- ลบปุ่มกล้องโปรไฟล์ที่ไม่มีฟังก์ชัน
- ลบ badge "ผู้ดูแลระบบ" ออกจาก header และ profile
- ลบจุดเขียวกระพริบ (animate-ping) จากนาฬิกาและหน้า login
- ลบ brand header "Workspace" ออกจาก sidebar
- ลบ avatar วงกลมออกจาก header

### สิ่งที่เพิ่ม/แก้ไข
- Profile hero ขาวล้วน จัดกึ่งกลาง
- เพิ่มช่อง Username (read-only) ในหน้าโปรไฟล์
- Holiday widget แสดงปีและจำนวนวันหยุดแบบ dynamic
- Dashboard loading spinner อยู่ใน DashboardLayout แล้ว
- Notification "ระบบพร้อมใช้งาน" ใช้ sessionStorage ไม่โผล่ซ้ำ
- Touch target ของ Sidebar เพิ่มเป็น 48px (WCAG)

---

## 🤖 AI Agentic Workflow (Superpowers Skills)

โปรเจกต์นี้ติดตั้งชุดทักษะ **Superpowers** ไว้ที่ `.agents/skills/` พร้อมไฟล์ bootstrap `GEMINI.md` เพื่อให้ AI Coding Assistants (Antigravity, Gemini, Claude Code) ทำงานร่วมกับนักพัฒนาอย่างมีวินัย:

- **Brainstorming:** ระดมความคิดและออกแบบก่อนเริ่มโค้ดฟีเจอร์ใหม่
- **Test-Driven Development (TDD):** บังคับเขียน Test ก่อน (Red) เขียนโค้ดให้ผ่าน (Green) แล้วจึงปรับปรุง (Refactor)
- **Systematic Debugging:** วิเคราะห์หาสาเหตุรากฐาน (Root Cause) แทนการเดาสุ่ม
- **Writing & Executing Plans:** แตกงานเป็นขั้นตอนย่อยพร้อมเกณฑ์การตรวจสอบ
- **Verification Before Completion:** รันคำสั่งทดสอบจริงและยืนยันผลก่อนสรุปงาน

---

**พร้อมเริ่มพัฒนาแล้ว! 🚀**

สำหรับข้อมูลเพิ่มเติม อ่าน [`README.md`](README.md), [`docs/setup/quick-reference.md`](docs/setup/quick-reference.md) และ [`docs/internal/project-analysis.md`](docs/internal/project-analysis.md)
