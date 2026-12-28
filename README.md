# FerreControl
### Inventory and Sales Management System for Hardware Stores

FerreControl is a web-based application designed to help hardware stores manage product inventories, sales, and stock movements through a centralized platform.

The project focuses on improving inventory visibility and reducing discrepancies between registered stock and actual product availability through real-time updates.

**Academic Team Project | Systems Engineering**

## Overview

Small hardware stores often manage inventory through notebooks or disconnected spreadsheets, making it difficult to maintain accurate stock information.

FerreControl addresses this problem by providing a centralized inventory and sales management system connected to a MySQL database.

Customers can browse products and make demonstration purchases, while authorized employees can manage inventory, record stock movements, review sales, and generate reports.

## Key Features

- **Product Management:** Create, edit, deactivate, and manage products.
- **Inventory Control:** Register incoming stock and inventory adjustments.
- **Sales Management:** Register demonstration purchases and maintain sales records.
- **Real-Time Updates:** Synchronize inventory changes across connected browsers using Socket.IO.
- **User Authentication:** Protected employee access using JWT and password hashing.
- **Sales Reports:** Review sales history, product performance, and inventory summaries.
- **Image Management:** Upload and manage product images with file validation.
- **Input Validation:** Validate incoming data and protect database operations.

## Technology Stack

| Category | Technologies |
|---|---|
| Backend | Node.js, Express.js |
| Frontend | HTML5, CSS3, JavaScript |
| Database | MySQL 8 |
| Database Connectivity | mysql2 |
| Real-Time Communication | Socket.IO |
| Authentication | JSON Web Tokens (JWT), bcryptjs |
| Security | Express middleware, rate limiting, security headers |
| Development Tools | Git, GitHub, Visual Studio Code, Docker |

## System Architecture

FerreControl follows a client-server architecture:

1. **Frontend:** Provides the customer catalog and employee management interface.
2. **Backend:** Node.js and Express handle business logic and REST API requests.
3. **Database:** MySQL stores products, categories, users, sales, and inventory movements.
4. **Real-Time Communication:** Socket.IO notifies connected browsers when inventory information changes.

```text
          CLIENT BROWSER
                 |
          HTML / CSS / JS
                 |
          REST API / HTTP
                 |
          NODE.JS + EXPRESS
             /       \
            /         \
         MYSQL      SOCKET.IO
                        |
                 CONNECTED CLIENTS
```

## Project Structure

```text
ferrecontrol/
├── config/
│   └── db.js
├── controllers/
├── docs/
├── middleware/
├── public/
│   ├── css/
│   ├── js/
│   ├── index.html
│   └── trabajador.html
├── routes/
├── scripts/
├── test/
├── utils/
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
└── server.js
```

## Installation and Configuration

### Prerequisites

- Node.js 18 or higher.
- npm.
- MySQL 8.
- Git.

### 1. Clone the repository

```bash
git clone https://github.com/VAPORKILL/ferrecontrol.git
cd ferrecontrol
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a local `.env` file from the example:

**Windows PowerShell**
```powershell
Copy-Item .env.example .env
```

**Linux / macOS**
```bash
cp .env.example .env
```

Configure your local database credentials and application settings in `.env`.

Generate a secure JWT secret using:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Keep your `.env` file private. Never commit real credentials or secrets.

### 4. Database setup

FerreControl requires a MySQL 8 database with the project schema initialized before the application can run.

The database initialization script used in the original academic development environment (`Preparar_MySQL_FerreControl.ps1`) is maintained separately and is not currently included in this repository.

A reproducible database setup script must be added before a fresh installation can be completed using this repository alone.

### 5. Create an employee account

After configuring the database:

```bash
npm run create-worker
```

Follow the terminal prompts to register an employee account.

### 6. Run the application

Development mode:

```bash
npm run dev
```

Production-style start:

```bash
npm start
```

The application uses port 3000 by default.

Health check:

```text
http://localhost:3000/api/health
```

## Testing

Run the automated test suite:

```bash
npm test
```

Tests use Node.js's built-in test runner.

## API Overview

| Endpoint | Description |
|---|---|
| `/api/health` | Application health check |
| `/api/auth` | Employee authentication |
| `/api/productos` | Product and inventory management |
| `/api/ventas` | Sales registration and history |
| `/api/movimientos` | Inventory movement history |
| `/api/reportes` | Sales and inventory reports |

Administrative operations require employee authentication.

## Project Scope and Limitations

FerreControl is an academic prototype.

- Purchases are demonstration transactions; no real payment processing is implemented.
- Invoice generation is not included.
- Supplier and product return management are outside the current scope.
- Real-time notifications require the Node.js server and connected browsers to remain active.

## Future Improvements

- Reproducible database initialization.
- Automated deployment.
- Additional reporting and analytics.
- Expanded automated testing.
- Further improvements to inventory management.

## Contributors

Developed by a team of three Systems Engineering students as an academic web development project.

**Emiliano Conrado Navarrete**  
Backend configuration, MySQL database integration, and software development contributions.

---

**Repository:** [github.com/VAPORKILL/ferrecontrol](https://github.com/VAPORKILL/ferrecontrol)