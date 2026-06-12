const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcrypt'); // Added for secure password hashing

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const db = new sqlite3.Database('./gatepass.db', (err) => {
    if (err) console.error('Database instantiation error:', err.message);
    else console.log('Connected to VSP Industrial SQLite Database.');
});

// Initialize Relational Tables
db.serialize(() => {
    // NEW: SYSTEM USERS SECURITY REGISTRY
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        employee_id TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL
    )`);

    // MODULE 1: MATERIAL MASTER
    db.run(`CREATE TABLE IF NOT EXISTS materials (
        material_id TEXT PRIMARY KEY,
        material_name TEXT NOT NULL,
        description TEXT,
        category TEXT
    )`);

    // MODULE 2, 3, 4: GATE PASS REGISTRY
    db.run(`CREATE TABLE IF NOT EXISTS gatepasses (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        pass_number TEXT UNIQUE,
        material_id TEXT,
        quantity INTEGER,
        purpose TEXT,
        pass_type TEXT,            
        return_date TEXT,          
        status TEXT DEFAULT 'Pending', 
        security_exit_time TEXT,   
        security_entry_time TEXT,  
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(material_id) REFERENCES materials(material_id)
    )`);

    // Seed Material Master baseline data if empty
    db.get("SELECT COUNT(*) as count FROM materials", [], (err, row) => {
        if (row.count === 0) {
            const stmt = db.prepare("INSERT INTO materials VALUES (?, ?, ?, ?)");
            stmt.run("MAT-001", "Blast Furnace Refractory Bricks", "High-temp bricks for furnace lining", "Production");
            stmt.run("MAT-002", "Conveyor Induction Motor (50KW)", "Heavy-duty drive motor for SMS", "Electrical");
            stmt.run("MAT-003", "Hydraulic Control Valve Blocks", "High-pressure fluid regulation kits", "Mechanical");
            stmt.run("MAT-004", "Structural Steel Scrap Rods", "Leftover cut rebars from LMMM mill", "Scrap");
            stmt.finalize();
            console.log("Material Master seeded with VSP inventory profiles.");
        }
    });
});

// --- NEW: SECURE USER REGISTRATION ENDPOINT ---
app.post('/api/register', async (req, res) => {
    const { employeeId, password, role } = req.body;

    if (!employeeId || !password || !role) {
        return res.status(400).json({ success: false, message: 'All registration fields are required.' });
    }

    const cleanId = employeeId.trim().toLowerCase();

    try {
        // Hash the password for secure database storage
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(password, saltRounds);

        const query = `INSERT INTO users (employee_id, password_hash, role) VALUES (?, ?, ?)`;
        db.run(query, [cleanId, passwordHash, role], function(err) {
            if (err) {
                if (err.message.includes('UNIQUE constraint failed')) {
                    return res.status(400).json({ success: false, message: 'Employee ID is already registered!' });
                }
                return res.status(500).json({ success: false, message: err.message });
            }
            res.status(201).json({ success: true, message: 'User registered successfully!' });
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Server security encryption error.' });
    }
});

// --- UPDATED: SECURE AUTHENTICATION ENDPOINT ---
app.post('/api/login', (req, res) => {
    const employeeId = req.body.employeeId ? req.body.employeeId.trim().toLowerCase() : '';
    const password = req.body.password ? req.body.password.trim() : '';

    if (!employeeId || !password) {
        return res.status(400).json({ success: false, message: 'Please enter both Employee ID and Password.' });
    }

    const query = `SELECT * FROM users WHERE employee_id = ?`;
    db.get(query, [employeeId], async (err, user) => {
        if (err) return res.status(500).json({ success: false, message: err.message });
        
        if (!user) {
            return res.status(401).json({ success: false, message: 'Invalid Employee ID or Password.' });
        }

        // Compare incoming typed plaintext password with the hashed DB string
        const match = await bcrypt.compare(password, user.password_hash);
        
        if (match) {
            res.json({ success: true, role: user.role });
        } else {
            res.status(401).json({ success: false, message: 'Invalid Employee ID or Password.' });
        }
    });
});

// --- MODULE 5: Fetch Live Dashboard Metrics ---
app.get('/api/dashboard/metrics', (req, res) => {
    const query = `
        SELECT 
            COUNT(*) as total,
            SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) as pending,
            SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) as approved,
            SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) as rejected,
            SUM(CASE WHEN status = 'Returned' THEN 1 ELSE 0 END) as returned,
            SUM(CASE WHEN status = 'Exited' THEN 1 ELSE 0 END) as exited
        FROM gatepasses`;
    
    db.get(query, [], (err, row) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({
            total: row.total || 0,
            pending: row.pending || 0,
            approved: row.approved || 0,
            rejected: row.rejected || 0,
            returned: row.returned || 0,
            exited: row.exited || 0
        });
    });
});

// MODULE 1: Get Material Master List
app.get('/api/materials', (req, res) => {
    db.all("SELECT * FROM materials", [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// MODULE 2, 3, 4: Get All Gate Passes
app.get('/api/passes', (req, res) => {
    const query = `
        SELECT gp.*, m.material_name, m.category 
        FROM gatepasses gp
        JOIN materials m ON gp.material_id = m.material_id
        ORDER BY gp.id DESC`;
    db.all(query, [], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// MODULE 2: Raise New Gate Pass Request
app.post('/api/passes', (req, res) => {
    const { material_id, quantity, purpose, pass_type, return_date } = req.body;
    const tracking_prefix = pass_type === 'Returnable' ? 'RGP' : 'NRGP';
    const pass_number = `VSP-${tracking_prefix}-${Date.now().toString().slice(-5)}`;

    const query = `INSERT INTO gatepasses (pass_number, material_id, quantity, purpose, pass_type, return_date) VALUES (?, ?, ?, ?, ?, ?)`;
    db.run(query, [pass_number, material_id, quantity, purpose, pass_type, return_date || 'N/A'], function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.status(201).json({ message: "Gate pass submitted successfully." });
    });
});

// MODULE 3 & 4: State Action Engine
app.patch('/api/passes/:id/action', (req, res) => {
    const { id } = req.params;
    const { action } = req.body; 
    
    let query = "UPDATE gatepasses SET status = ? WHERE id = ?";
    let params = [action, id];

    const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

    if (action === 'Exited') {
        query = "UPDATE gatepasses SET status = ?, security_exit_time = ? WHERE id = ?";
        params = ['Exited', timestamp, id];
    } else if (action === 'Returned') {
        query = "UPDATE gatepasses SET status = ?, security_entry_time = ? WHERE id = ?";
        params = ['Returned', timestamp, id];
    }

    db.run(query, params, function(err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: `Pass transit state updated to: ${action}` });
    });
});

app.listen(PORT, () => console.log(`Material Gate Pass Core online at http://localhost:${PORT}`));