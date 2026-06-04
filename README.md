# 🗺️ SecureLandX 2026 - Blockchain Land Registry & Document Verification

A decentralized, AI-powered land registration and ownership transfer platform. By combining a **hand-crafted permissioned blockchain network** (written in Python/SQLite) with **Mistral OCR document extraction** and **IPFS (Pinata) storage**, SecureLandX ensures that land deeds, survey numbers, and ownership boundaries are immutable, verifiable, and protected against fraud.

---

## 🏗️ System Architecture & Workflow

The platform coordinates actors across citizen buyers, land owners, and government registry authorities:

```mermaid
graph TD
    User[Citizen / Buyer] -->|Upload Patta Document| Flask[Flask Backend API]
    Flask -->|Request OCR| Mistral[Mistral AI OCR Engine]
    Mistral -->|Parse Fields| Verify[Cross-Check land_records.csv]
    
    Verify -->|If Valid| IPFS[Pinata IPFS Gateway]
    IPFS -->|Anchor Deed CID| Blockchain[SQLite Blockchain Ledger]
    
    subgraph Private Permissioned Chain
        Blockchain -->|Seal Block| SHA256[SHA-256 Block Hashing & Nonces]
        SHA256 -->|Track ID| Explorer[On-chain Ledger Explorer]
    end
    
    Authority[Government Authority] -->|Review Verification Queue| Flask
    Authority -->|Lock Site Visit / Reg Date| Flask
    
    Owner[Land Owner] -->|Propose Schedule & Sign| Flask
```

### 1. AI-Powered OCR Verification
- Scans uploaded property document images (Patta, EC, Chitta).
- Calls **Mistral OCR API** (`mistral-ocr-latest`) to transcribe text into markdown.
- Uses regex filters in [ocr_engine.py](file:///C:/Users/acer/.gemini/antigravity/scratch/Securelandx2026/backend/ocr_engine.py) to extract variables: Record ID, District, Survey Number, Owner Name, and Mobile.
- Cross-references extracted variables against a verified government master database (`land_records.csv`).

### 2. Private Permissioned Blockchain
- Custom blockchain ledger built without third-party frameworks, persisted inside `securelandx.db`.
- Nodes (Authorities, Citizens, Land Owners) must request synchronization access (`slx_access_requests`) which must be authorized by the Network Admin.
- Seals transaction payloads into a chain of blocks containing an index, UTC timestamp, data payload, random nonce, and the previous block's SHA-256 hash.
- Features redacting capabilities for public queries, hashing sensitive PII (emails, names, pan/aadhaar numbers, phone contacts) while keeping administrative records plain.

### 3. IPFS Integration
- Connects to the **Pinata Cloud API** (or local IPFS daemon) to pin uploaded certificates.
- Returns immutable Content Identifiers (CIDs) and public gateway URLs (e.g., `https://ipfs.io/ipfs/<CID>`), anchoring the documents to the blockchain ledger blocks.

---

## 🛠️ Technology Stack
- **Frontend Core**: React 18, Vite, TypeScript, React Router DOM
- **UI Styling**: Tailwind CSS, Shadcn UI (Radix UI components)
- **Backend API**: Flask (Python 3.10+), Flask-CORS
- **Database Storage**: SQLite (blockchain nodes/ledger), Pandas/CSV (predefined registry)
- **OCR Engine**: Mistral AI OCR API
- **Document Anchoring**: Pinata IPFS API
- **Visualizations**: Lucide React, Custom interactive SVG maps

---

## 📂 Project Directory Structure
```bash
├── backend/                        # Flask API Server
│   ├── app/                        # Subservices and routes logic
│   ├── data/
│   │   ├── predefined/             # Predefined master land registry tables
│   │   │   └── land_records.csv    # Government land datasets (1,000+ records)
│   │   └── registered/             # Active user profiles and buy requests databases
│   ├── uploads/                    # Temporary folder for local uploaded image scans
│   ├── app.py                      # Primary Flask app endpoint definitions
│   ├── blockchain_service.py       # Custom SQLite SHA-256 blockchain database engine
│   ├── database.py                 # SQLite helper connections
│   ├── ocr_engine.py               # Mistral OCR requests handler
│   ├── generate_all_samples.py     # Script to generate mock land data CSVs
│   └── requirements.txt            # Python backend packages
├── src/                            # React Frontend
│   ├── components/                 # UI layouts, maps, timelines, and explorers
│   ├── pages/                      # Client screens (Dashboard, Marketplace, Auth)
│   ├── types/                      # TypeScript database schemas declarations
│   └── App.tsx                     # React routes registry
├── tailwind.config.ts              # Tailwind CSS theme styling configuration
├── vite.config.ts                  # Vite compilation configurations
├── Procfile                        # Heroku/Render deployment descriptor
├── requirements.txt                # Root Python packages index
└── README.md                       # Project documentation
```

---

## 🚀 Installation & Local Development Setup

To run this platform locally, follow these steps:

### 1. Backend Flask Server Setup

1. Navigate to the `backend/` directory:
   ```bash
   cd backend
   ```
2. Create and activate a Python virtual environment:
   ```bash
   python -m venv venv
   # On Windows:
   venv\Scripts\activate
   # On macOS/Linux:
   source venv/bin/activate
   ```
3. Install Python dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Configure your API credentials inside a `.env` file in the `backend/` folder:
   ```env
   MISTRAL_API_KEY=your_mistral_ocr_api_key
   PINATA_JWT=your_pinata_jwt_token_for_ipfs
   SLX_IPFS_GATEWAY=https://gateway.pinata.cloud/ipfs/
   ```
5. Run the Flask application:
   ```bash
   python app.py
   ```
   *The server will run on `http://127.0.0.1:5000`.*

---

### 2. Frontend React Client Setup

1. Open a new terminal and navigate to the project root directory:
   ```bash
   cd ..
   ```
2. Install node dependencies:
   ```bash
   npm install
   ```
3. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
   Ensure `.env` points to the active Flask server:
   ```env
   VITE_API_URL=http://localhost:5000
   ```
4. Run the React application in dev mode:
   ```bash
   npm run dev
   ```
5. Navigate to `http://localhost:5173` in your browser.
