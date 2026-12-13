# Running the trial on your own computer and phone

The trial runs **only on your computer**, and MongoDB runs on the same computer. Your phone opens the same site over Wi-Fi.
You do not need to change any code. You do not need Nginx, HTTPS or `systemd` for this trial. Those are for the VPS (Drop 4).

## 1. What you need
- **Python 3.11 or newer** (from python.org). On Windows, tick "Add Python to PATH" during install.
- **MongoDB Community Server** (from mongodb.com), installed and running on the computer.
- A computer and a phone on the **same Wi-Fi**.
- You do not need Node.js.

## 2. One-time setup
Open a terminal in the project folder (PowerShell on Windows):

```
cd backend
python -m venv venv
venv\Scripts\activate          (Mac/Linux:  source venv/bin/activate)
pip install -r requirements.txt
copy .env.example .env         (Mac/Linux:  cp .env.example .env)
```
Now open the file `backend/.env` and change three things: `JWT_SECRET` (the file shows the command that makes one),
`ADMIN_EMAIL` and `ADMIN_PASSWORD`. The rest is fine for a trial. Do not send this file to anyone.

## 3. Starting it each day (two terminals)
**Terminal 1: the backend**
```
cd backend
venv\Scripts\activate
uvicorn server:app --host 127.0.0.1 --port 8001
```
**Terminal 2: the website** (in the project folder, outside `backend`):
```
python dev_server.py
```
Terminal 2 prints the addresses:
- **On the computer:** `http://localhost:8080`
- **On the phone:** `http://192.168.x.x:8080` (use the address the terminal shows)

To stop, press `Ctrl+C` in both terminals. If you change Python code, restart the backend. If you change website code, just refresh the page.

> Do **not** use the VS Code Live Server (port 5501). It does not forward `/api`, so the site will show no data. Use `dev_server.py`.

## 4. If the phone cannot open the site
- Windows Firewall asks the first time. Choose **Allow** for **Private networks**. If you pressed Cancel, open Windows Defender Firewall and allow Python on the Private network.
- The computer and the phone must be on the **same Wi-Fi**. Guest Wi-Fi, and office or hotel Wi-Fi where devices cannot see each other (AP isolation), will not work. Home Wi-Fi or a phone hotspot is fine.
- The address must start with `http://` (not `https://`).

## 5. How to log in
- **Admin:** go to `/admin` and use `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
- **Company, representative, distributor:** create their logins in the admin **Accounts** tab, then log in at `/company`, `/rep` and `/distributor`.
- **Buyer:** Google sign-in cannot work on a local address (Google only accepts website addresses you registered, not IP addresses). So on a trial server the
  sign-in window shows a **"Test login"** box (because of `BUYER_PASSWORD_LOGIN=1`). Press **"Create a test buyer account"**, use made-up details, choose your 3 sample documents
  **in one go** (the form shows each file with its type), then **verify the KYC** in the admin. This box must never appear on the real site: there, always keep `BUYER_PASSWORD_LOGIN` at 0.

## 6. The full trial path (do it in this order and note what you see at each step)
1. Log in as admin. **Accounts > Companies:** create a company, press **Edit**, and create its panel login.
2. **Accounts > Distributors and Representatives:** create a distributor and a representative (give the rep a PIN prefix such as `823`) and create logins for both.
3. **Accounts > Authorisations:** authorise the distributor for that company (PIN `823`).
4. Log in as the company at `/company`: add a product, upload images and a brochure with **one** "Choose files" button, then press **Send for review**.
5. As admin, open **Accounts > Product review** and approve it. The product should now show in the shop (and not before).
6. Create a test buyer (see above) and verify the KYC in the admin.
7. As the buyer, open the product and enter PIN `823001`. You should see the rep card and the distributor name. Press **Contact rep** and **Request via distributor** (on a phone, WhatsApp should open).
8. Log in as the rep at `/rep`: the enquiry is there. Set it to **Contacted**. At `/distributor` the distributor sees the request.
9. In the company panel, look at the **Enquiries** tab and the **Dashboard** numbers. In the admin, look at **Accounts > Enquiries** and **Lead Reports** (the weekly report and the overdue list now include representatives).
10. In the admin, press **View as** on the company. A new tab opens in read-only mode and blocks any change. The company's **Activity** tab shows that visit.
11. Suspend the company. Its login must stop working at once.

12. Without logging in, click the search box. The "I'm not a robot" window opens. Tick it, then search. Log in as a buyer and the window never appears.
13. On the home page, open **Companies** or **Categories**: the two round help buttons hide while the list is open. Press **Find Sales Point** (the lower round button) to see the drawn map, and open the **Contact** page to see the map there.
14. As admin, open **Site Settings** and change the sales point name, address, directions link or map link. Change a product's **Availability** in the product list and see the sign on the shop cards and the product page.

You can also run the automatic tests (in the virtual environment, with the backend running, in a new terminal):
```
cd backend
pip install pytest requests
python -m unittest tests.test_accounts_logic tests.test_drop2_logic tests.test_drop3_logic tests.test_rep_reports_logic tests.test_searchguard tests.test_product_rules
set API_BASE_URL=http://127.0.0.1:8001
set ADMIN_EMAIL=your-admin-email
set ADMIN_PASSWORD=your-admin-password
python -m pytest tests/test_accounts_api.py tests/test_company_panel_api.py tests/test_drop3_api.py -v
```
(On Mac/Linux use `export` instead of `set`.) The API tests create fake companies in the trial database and delete them again. The test buyer and its enquiries stay.

To check that every page fits small screens, run `python tools/responsive_audit.py` (it needs `pip install playwright` and `playwright install chromium`). The other browser checks are `tools/upload_ui_test.py`, `tools/search_check_ui_test.py`, `tools/availability_ui_test.py` and `tools/corrections_ui_test.py`. `python tools/static_checks.py` needs no browser.

## 7. What is different on a phone
- The **"Copy link"** button (company panel, Files tab) does not work on a phone over an http address. Copy the link another way, or do that step on the computer.
- The **WhatsApp** buttons need WhatsApp installed on the phone.
- **"View as"** opens a new tab. If the browser blocks pop-ups, allow them.
- File upload works from the phone camera or gallery.

## 8. Staying safe (even in a trial)
- Anyone on the same Wi-Fi who knows the address can open the site. Use your home Wi-Fi, and stop `dev_server.py` when you finish.
- **Do not upload real buyers' KYC documents.** Use made-up names and sample files only.
- Never upload or share `backend/.env`.
- Back up before you install each new drop: `mongodump --db mededge_trial --out backup-todays-date`
- To wipe all trial data: open `mongosh`, run `use mededge_trial`, then `db.dropDatabase()`. Also delete the `backend/local_uploads` folder.

## 9. Common problems
| Problem | Cause and fix |
|---|---|
| Backend stops at start with `KeyError: 'MONGO_URL'` | The `backend/.env` file is missing or in the wrong folder |
| The site opens but shows no data, or says "backend is not answering" | Terminal 1 (the backend) is not running, or not on port 8001 |
| The site has no styling | You opened `index.html` or Live Server directly. Open the `dev_server.py` address instead |
| `Address already in use` | Another program uses port 8080 or 8001. Try `python dev_server.py --port 8090` |
| It cannot connect to MongoDB | The MongoDB service is not running |
| The buyer "Test login" box does not show | `.env` does not have `BUYER_PASSWORD_LOGIN=1`, or you did not restart the backend |
| "Too many attempts" after wrong passwords | Wait 15 minutes, or restart the backend (the lockout is kept in memory) |

## 10. After the trial
When the VPS and the domain are ready, we build Drop 4 (Nginx, HTTPS, MongoDB security, backups, `systemd`).
