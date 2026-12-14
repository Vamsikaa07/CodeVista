const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = 8080;

function getGeminiApiKey() {
    try {
        const configPath = path.join(__dirname, 'config.json');
        if (fs.existsSync(configPath)) {
            const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
            if (data && data.GEMINI_API_KEY) {
                return data.GEMINI_API_KEY.trim();
            }
        }
    } catch (e) {
        // Ignore config reading errors
    }
    return process.env.GEMINI_API_KEY || '';
}

const server = http.createServer((req, res) => {
    // Add CORS Headers to allow direct browser calls
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    // Handle CORS preflight options
    if (req.method === 'OPTIONS') {
        res.writeHead(200);
        res.end();
        return;
    }

    if (req.method === 'POST' && req.url === '/compile') {
        console.log(`[INFO] Received compilation request`);
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                const { code } = JSON.parse(body);
                if (!code) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "No code provided" }));
                    return;
                }

                const classMatch = code.match(/class\s+([A-Za-z0-9_]+)/);
                const className = classMatch ? classMatch[1] : "Program";
                const tempDir = path.join(__dirname, 'temp_build');

                if (!fs.existsSync(tempDir)) {
                    fs.mkdirSync(tempDir);
                }

                const filePath = path.join(tempDir, `${className}.java`);
                fs.writeFileSync(filePath, code);

                exec(`javac "${filePath}"`, (compileErr, stdout, stderr) => {
                    if (compileErr || stderr) {
                        cleanupTempFiles(tempDir, className);
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: false,
                            compileError: stderr || compileErr.message,
                            output: ""
                        }));
                        return;
                    }

                    exec(`java -cp "${tempDir}" ${className}`, (runErr, runStdout, runStderr) => {
                        cleanupTempFiles(tempDir, className);
                        
                        if (runErr || runStderr) {
                            res.writeHead(200, { 'Content-Type': 'application/json' });
                            res.end(JSON.stringify({
                                success: false,
                                runtimeError: runStderr || runErr.message,
                                output: runStdout || ""
                            }));
                            return;
                        }

                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            success: true,
                            output: runStdout
                        }));
                    });
                });
            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Internal compiler error: " + e.message }));
            }
        });
    } else if (req.method === 'POST' && req.url === '/hints') {
        console.log(`[INFO] Received AI hints proxy request`);
        let body = '';
        req.on('data', chunk => { body += chunk.toString(); });
        req.on('end', () => {
            try {
                const { prompt } = JSON.parse(body);
                const apiKey = getGeminiApiKey();
                console.log(`[INFO] Loaded Gemini API key: ${apiKey ? "YES (starts with " + apiKey.substring(0, 5) + "...)" : "NO"}`);
                
                if (!apiKey) {
                    res.writeHead(400, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "Gemini API key is not configured in config.json" }));
                    return;
                }

                const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${apiKey}`;
                
                const postData = JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: {
                        responseMimeType: "application/json",
                        responseSchema: {
                            type: "OBJECT",
                            properties: {
                                hints: {
                                    type: "ARRAY",
                                    items: {
                                        type: "OBJECT",
                                        properties: {
                                            level: { type: "INTEGER" },
                                            text: { type: "STRING" }
                                        },
                                        required: ["level", "text"]
                                    }
                                }
                            },
                            required: ["hints"]
                        }
                    }
                });

                const apiReq = https.request(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Content-Length': Buffer.byteLength(postData)
                    }
                }, apiRes => {
                    console.log(`[INFO] Gemini API response status code: ${apiRes.statusCode}`);
                    let responseBody = '';
                    apiRes.on('data', chunk => { responseBody += chunk; });
                    apiRes.on('end', () => {
                        res.writeHead(apiRes.statusCode, { 'Content-Type': 'application/json' });
                        res.end(responseBody);
                    });
                });

                apiReq.on('error', err => {
                    console.error(`[ERROR] Gemini request failed:`, err);
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: "Gemini API request failed: " + err.message }));
                });

                apiReq.write(postData);
                apiReq.end();

            } catch (e) {
                res.writeHead(500, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: "Internal server error: " + e.message }));
            }
        });
    } else if (req.method === 'GET') {
        let reqPath = req.url.split('?')[0];
        if (reqPath === '/' || reqPath === '') {
            reqPath = '/index.html';
        }

        // Normalize and guard against directory traversal
        const safePath = path.normalize(path.join(__dirname, reqPath));
        if (!safePath.startsWith(__dirname) || path.basename(safePath).toLowerCase() === 'config.json') {
            res.writeHead(403, { 'Content-Type': 'text/plain' });
            res.end("Forbidden");
            return;
        }

        const mimeTypes = {
            '.html': 'text/html; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.js': 'application/javascript; charset=utf-8',
            '.json': 'application/json; charset=utf-8',
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.svg': 'image/svg+xml',
            '.ico': 'image/x-icon',
            '.woff': 'font/woff',
            '.woff2': 'font/woff2',
            '.ttf': 'font/ttf'
        };

        const ext = path.extname(safePath).toLowerCase();
        const contentType = mimeTypes[ext] || 'application/octet-stream';

        fs.readFile(safePath, (err, data) => {
            if (err) {
                res.writeHead(404, { 'Content-Type': 'text/plain' });
                res.end("Not Found");
                return;
            }
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(data);
        });
    } else {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end("Not Found");
    }
});

function cleanupTempFiles(dir, className) {
    try {
        const javaFile = path.join(dir, `${className}.java`);
        const classFile = path.join(dir, `${className}.class`);
        if (fs.existsSync(javaFile)) fs.unlinkSync(javaFile);
        if (fs.existsSync(classFile)) fs.unlinkSync(classFile);
        
        const files = fs.readdirSync(dir);
        files.forEach(file => {
            if (file.startsWith(`${className}$`) && file.endsWith('.class')) {
                fs.unlinkSync(path.join(dir, file));
            }
        });
    } catch (e) {
        // Ignore cleanup errors
    }
}

server.listen(PORT, () => {
    console.log(`\n======================================================`);
    console.log(`CodeVista Workspace & Compiler Server is RUNNING 🚀`);
    console.log(`Open in Browser: http://localhost:${PORT}`);
    console.log(`Compiler Endpoint: http://localhost:${PORT}/compile`);
    console.log(`Gemini Hints:      http://localhost:${PORT}/hints`);
    console.log(`======================================================\n`);
});
