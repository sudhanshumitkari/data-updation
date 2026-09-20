# Vercel Deployment & Mobile Usage Guide

This guide explains how to deploy your real-time Upstox market terminal to **Vercel** and use the mobile-responsive interface with **zero-click auto-connect**.

---

## 1. Quick Deploy to Vercel (2 Minutes)

### Option A: Via GitHub (Recommended)
1. Push your project to a GitHub repository:
   ```bash
   git init
   git add .
   git commit -m "Upstox mobile terminal"
   git remote add origin https://github.com/your-username/your-repo.git
   git push -u origin main
   ```
2. Go to **[https://vercel.com/new](https://vercel.com/new)** and import your repository.
3. In the project configuration:
   - **Root Directory**: Click `Edit` and select **`frontend`**.
   - **Framework Preset**: **Vite** (detected automatically).
   - **Build Command**: `npm run build` (default).
   - **Output Directory**: `dist` (default).
4. Click **Deploy**! Your app will be live at:
   `https://your-project.vercel.app`

---

### Option B: Via Vercel CLI (Direct from Terminal)
```powershell
cd frontend
npx vercel
```
Follow the prompts (set output directory to `dist`).

---

## 2. Connecting the Vercel Frontend to the Backend

Because Vercel is a static hosting platform, the high-performance Python + C++ calculation engine (`backend/server.py` and `cpp_engine/market_engine.dll`) runs on your host machine or cloud server.

### When using on your Mobile Phone:
To access live continuous ticks on your mobile phone from your Vercel URL, the mobile browser needs to connect to the backend:

1. **Expose your local backend via free Cloudflare Tunnel or ngrok** (from your computer):
   ```powershell
   # Using free Cloudflare Tunnel (no account required):
   winget install Cloudflare.cloudflared
   cloudflared tunnel --url http://127.0.0.1:8000
   ```
   *Cloudflare will print a public HTTPS URL (e.g. `https://random-words.trycloudflare.com`).*

2. **Configure in the App**:
   - Open your Vercel link (`https://your-project.vercel.app`) on your phone.
   - Tap the **Settings** gear icon (⚙️) in the top-right corner.
   - Paste the public URL into **Backend API Server URL** and tap **Save & Reconnect**.

---

## 3. Zero-Click Auto-Connect

You **never need to click "Connect" every time**:
1. Paste your daily Upstox Access Token once into the token field (or in Settings).
2. It is securely saved in browser `localStorage`.
3. Every time you open or refresh the page (on iPhone, Android, or PC), the terminal **automatically authenticates and connects to the live stream immediately** in the background!

---

## 4. Mobile Features

- **Watchlist Card View (Default on Mobile)**:
  - Clean, touch-friendly list showing Symbol, NSE badge, LTP, and % Change.
  - **Tap any stock card** to expand the details drawer showing:
    - Day Open, High, Low, Close
    - Total Volume
    - Bid & Ask Depth
    - Last Update Time
- **Continuous Table View**:
  - Tap the **Table** toggle icon in the top header anytime to switch to the full 12-column continuous table.
- **Horizontal Swipeable KPI Strip**:
  - Advances/Declines, Top Gainer, Top Loser, and Volume scroll horizontally with a swipe gesture.
- **Mobile Drawer**:
  - Tap the hamburger icon (☰) to access token management on small screens.

