/* ==========================================
   CodeVista JS - Dynamic AST Trace Engine
   ========================================== */

// App State
let currentStep = 0;
let isBuggy = true; // Loop state: true = "curr != null", false = "curr.next != null"
let isPlaying = false;
let playInterval = null;
let unlockedHints = 1;
let monacoEditor = null;
let activeDecorations = [];
let crashDecorations = [];

// Panel references for layout controls
let editorPanelEl = null;
let visualizerPanelEl = null;
let coachPanelEl = null;

// Layout ratios
let ratioEditor = 0.35;
let ratioVisualizer = 0.45;
let ratioCoach = 0.20;

// Session feedback states
let hintFeedbackState = { 1: null, 2: null, 3: null, 4: null };
let rephrasedHintsCache = { 1: null, 2: null, 3: null, 4: null };

// Visualizer State Trace variables
let currentTraceType = "linkedlist";
let activeTraceSteps = [];
let hasCompiled = false;

// Pre-written simplified fallback hints for offline use
const fallbackRephrased = {
    1: "To state it simply: look at the variable 'head'. Before checking or modifying 'head.next', is 'head' itself null? If it is null, trying to access its next node will crash.",
    2: "Think about this: 'curr' is your walker. If 'curr' advances off the edge to NULL, can you ask for its 'next'? No! Make sure 'curr' stops when it is at the last node.",
    3: "Conceptually: check 'curr != null' and 'curr.next != null' in your loop condition. Stopping one step earlier prevents the NullPointerException.",
    4: "Action: Edit the while loop condition in your editor to stop before curr reaches NULL. Verify line 17 matches 'curr != null && curr.next != null' and run again."
};

// Hints Text Data (Default progressive 4 hints)
const hintsData = [
    { level: 1, text: "Verify how the list updates when a new node is inserted at the head." },
    { level: 2, text: "Check that Node 10 is correctly linked to Node 20." },
    { level: 3, text: "Check that Node 20 is correctly linked to Node 30." },
    { level: 4, text: "A node reference is accessed or dereferenced when it is null." }
];

// Predefined code template
const defaultJavaCode = `class LinkedList {
    Node head;

    void insertAtHead(int data) {
        Node newNode = new Node(data);
        newNode.next = head;
        head = newNode;
    }

    void insertAtIndex(int index, int data) {
        if (index == 0) {
            insertAtHead(data);
            return;
        }
        Node curr = head;
        int i = 0;
        while (i < index - 1 && curr != null) {
            curr = curr.next;
            i++;
        }
        Node newNode = new Node(data);
        newNode.next = curr.next;
        curr.next = newNode;
    }
}`;

// Dynamic Linked List trace generator based on user code values
function generateLinkedListTrace(code, isBuggy) {
    let headVal = 10;
    let val1 = 20;
    let val2 = 30;
    let val3 = 40;

    const headMatch = code.match(/insertAtHead\(\s*([0-9]+)\s*\)/) || code.match(/head\s*=\s*new\s+Node\(\s*([0-9]+)\s*\)/);
    if (headMatch) headVal = parseInt(headMatch[1]);

    const indexCalls = [];
    const idxRegex = /(?:insertAtIndex|push|add)\(\s*([0-9]+)\s*,\s*([0-9]+)\s*\)/g;
    let idxMatch;
    while ((idxMatch = idxRegex.exec(code)) !== null) {
        indexCalls.push({ index: parseInt(idxMatch[1]), val: parseInt(idxMatch[2]) });
    }
    // Sequential insertions
    const singleRegex = /(?:insert|add|enqueue|push)\(\s*([0-9]+)\s*\)/g;
    let singleMatch;
    let seqIdx = 1;
    while ((singleMatch = singleRegex.exec(code)) !== null) {
        const val = parseInt(singleMatch[1]);
        if (val !== headVal && !indexCalls.some(c => c.val === val)) {
            indexCalls.push({ index: seqIdx++, val: val });
        }
    }

    if (indexCalls.length > 0) {
        if (indexCalls[0]) val1 = indexCalls[0].val;
        if (indexCalls[1]) val2 = indexCalls[1].val;
        if (indexCalls[2]) val3 = indexCalls[2].val;
    }

    if (isBuggy) {
        return [
            {
                line: 7,
                operation: `Inserting ${headVal} at Head`,
                explanation: `Execution Step 1: Node ${headVal} is inserted as the first node in the list. <code>HEAD</code> is updated to point to Node ${headVal}.`,
                vars: { head: `Node(${headVal})`, curr: "null", newNode: `Node(${headVal})` },
                render: () => renderCanvasNodes([
                    { id: `${headVal}`, val: headVal, next: "null", pointers: ["head"] },
                    { id: "null", val: "null", pointers: [] }
                ])
            },
            {
                line: 22,
                operation: `Inserting ${val1} at Index 1`,
                explanation: `Execution Step 2: Node ${val1} is appended to Node ${headVal}. Node ${headVal}'s <code>next</code> pointer is updated to point to Node ${val1}.`,
                vars: { head: `Node(${headVal})`, curr: `Node(${headVal})`, newNode: `Node(${val1})` },
                render: () => renderCanvasNodes([
                    { id: `${headVal}`, val: headVal, next: `${val1}`, pointers: ["head", "curr"] },
                    { id: `${val1}`, val: val1, next: "null", pointers: ["newNode"], pulse: true },
                    { id: "null", val: "null", pointers: [] }
                ])
            },
            {
                line: 23,
                operation: `Inserting ${val2} at Index 2`,
                explanation: `Execution Step 3: Node ${val2} is appended to Node ${val1}. Node ${val1}'s <code>next</code> pointer is updated to point to Node ${val2}.`,
                vars: { head: `Node(${headVal})`, curr: `Node(${val1})`, newNode: `Node(${val2})` },
                render: () => renderCanvasNodes([
                    { id: `${headVal}`, val: headVal, next: `${val1}`, pointers: ["head"] },
                    { id: `${val1}`, val: val1, next: `${val2}`, pointers: ["curr"] },
                    { id: `${val2}`, val: val2, next: "null", pointers: ["newNode"], pulse: true },
                    { id: "null", val: "null", pointers: [] }
                ])
            },
            {
                line: 22,
                operation: "NullPointerException Exception",
                explanation: `CRASH: <code>curr</code> became null during traversal out of list bounds. Accessing <code>curr.next</code> triggers a NullPointerException.`,
                vars: { head: `Node(${headVal})`, curr: "null (crashed)", newNode: `Node(${val3})` },
                render: () => {
                    renderCanvasNodes([
                        { id: `${headVal}`, val: headVal, next: `${val1}`, pointers: ["head"] },
                        { id: `${val1}`, val: val1, next: `${val2}`, pointers: [] },
                        { id: `${val2}`, val: val2, next: "null", pointers: [] },
                        { id: "null", val: "null", pointers: ["curr"], crash: true }
                    ]);
                    setMonacoCrashHighlight(22, 23);
                    document.getElementById("coachErrorBox").classList.remove("hidden");
                }
            }
        ];
    } else {
        return [
            {
                line: 7,
                operation: `Inserting ${headVal} at Head`,
                explanation: `Execution Step 1: Node ${headVal} is inserted as the first node in the list. <code>HEAD</code> is updated to point to Node ${headVal}.`,
                vars: { head: `Node(${headVal})`, curr: "null", newNode: `Node(${headVal})` },
                render: () => renderCanvasNodes([
                    { id: `${headVal}`, val: headVal, next: "null", pointers: ["head"] },
                    { id: "null", val: "null", pointers: [] }
                ])
            },
            {
                line: 22,
                operation: `Inserting ${val1} at Index 1`,
                explanation: `Execution Step 2: Node ${val1} is appended to Node ${headVal}. Node ${headVal}'s <code>next</code> pointer is updated to point to Node ${val1}.`,
                vars: { head: `Node(${headVal})`, curr: `Node(${headVal})`, newNode: `Node(${val1})` },
                render: () => renderCanvasNodes([
                    { id: `${headVal}`, val: headVal, next: `${val1}`, pointers: ["head", "curr"] },
                    { id: `${val1}`, val: val1, next: "null", pointers: ["newNode"], pulse: true },
                    { id: "null", val: "null", pointers: [] }
                ])
            },
            {
                line: 23,
                operation: `Inserting ${val2} at Index 2`,
                explanation: `Execution Step 3: Node ${val2} is appended to Node ${val1}. Node ${val1}'s <code>next</code> pointer is updated to point to Node ${val2}. Operation successful.`,
                vars: { head: `Node(${headVal})`, curr: `Node(${val1})`, newNode: `Node(${val2})` },
                render: () => {
                    renderCanvasNodes([
                        { id: `${headVal}`, val: headVal, next: `${val1}`, pointers: ["head"] },
                        { id: `${val1}`, val: val1, next: `${val2}`, pointers: ["curr"] },
                        { id: `${val2}`, val: val2, next: "null", pointers: ["newNode"], pulse: true },
                        { id: "null", val: "null", pointers: [] }
                    ]);
                    document.querySelectorAll(".heap-node").forEach(node => {
                        node.style.borderColor = "var(--accent-green)";
                        node.style.boxShadow = "0 0 12px rgba(16, 185, 129, 0.25)";
                    });
                }
            }
        ];
    }
}

// Helper to determine active steps list
function getSteps() {
    if (activeTraceSteps.length > 0) return activeTraceSteps;
    const code = monacoEditor ? monacoEditor.getValue() : defaultJavaCode;
    return generateLinkedListTrace(code, isBuggy);
}

// Monaco Initialization
function initMonacoEditor() {
    require.config({ paths: { 'vs': 'https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.39.0/min/vs' }});
    require(['vs/editor/editor.main'], function() {
        monacoEditor = monaco.editor.create(document.getElementById('monacoEditorContainer'), {
            value: "",
            language: 'java',
            theme: 'vs-dark',
            automaticLayout: true,
            fontSize: 12,
            fontFamily: 'JetBrains Mono',
            tabSize: 4,
            insertSpaces: true,
            minimap: { enabled: false },
            roundedSelection: true,
            scrollBeyondLastLine: false,
            readOnly: false,
            lineHeight: 20
        });
        
        // Dynamic Real-time compiler updates
        monacoEditor.onDidChangeModelContent(() => {
            updateDynamicTabTitle();
            const code = monacoEditor.getValue();
            if (hasCompiled) {
                rebuildExecutionTrace(code);
                updateStepUI();
            } else {
                const tempTraceType = detectTraceType(code);
                updateFooterMetadataForType(tempTraceType);
            }
        });
        
        updateDynamicTabTitle();
        writeToConsole("[JVM] System compiler loaded successfully. Ready to build.", "success");
    });
}

function updateDynamicTabTitle() {
    if (!monacoEditor) return;
    const code = monacoEditor.getValue();
    const match = code.match(/class\s+([A-Za-z0-9_]+)/);
    const tabTitleEl = document.querySelector(".tab-title");
    if (tabTitleEl) {
        if (match && match[1]) {
            tabTitleEl.innerText = match[1] + ".java";
        } else {
            tabTitleEl.innerText = "Program.java";
        }
    }
}

// Core Execution Trace Compiler
async function compileAndRun(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (!monacoEditor) return;
    
    // Set hasCompiled flag to true and reveal visualizer panel
    hasCompiled = true;
    
    // Automatically expand visualizer panel if collapsed
    if (visualizerPanelEl && visualizerPanelEl.classList.contains("collapsed")) {
        visualizerPanelEl.classList.remove("collapsed");
        const prevWidth = visualizerPanelEl.getAttribute("data-prev-width");
        if (prevWidth && prevWidth !== "48px") {
            visualizerPanelEl.style.width = prevWidth;
        } else {
            resetLayoutWidths();
        }
        if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
    }
    
    const placeholder = document.getElementById("visualizerPlaceholder");
    const body = document.getElementById("visualizerBody");
    const footer = document.getElementById("visualizerFooter");
    if (placeholder) placeholder.classList.add("hidden");
    if (body) body.classList.remove("hidden");
    if (footer) footer.classList.remove("hidden");
    
    // Reset session states
    hintFeedbackState = { 1: null, 2: null, 3: null, 4: null };
    rephrasedHintsCache = { 1: null, 2: null, 3: null, 4: null };
    
    const code = monacoEditor.getValue();
    clearConsole();
    
    writeToConsole("[INFO] Starting Java compilation...", "info");
    
    // Try executing through local JDK compilation server
    try {
        const res = await fetch("http://localhost:8080/compile", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code })
        });
        
        if (res.ok) {
            const data = await res.json();
            
            if (data.compileError) {
                // Real javac compilation error
                writeToConsole(data.compileError, "error");
                writeToConsole("[ERROR] Compilation failed: 1 error encountered.", "error");
                fetchGeminiHints(code, data.compileError, null);
                return;
            }
            
            writeToConsole("[SUCCESS] Compilation completed successfully via system JDK.", "success");
            writeToConsole("[INFO] Launching JVM runner...", "info");
            
            // Rebuild active visualizer traces
            hasCompiled = true;
            rebuildExecutionTrace(code);
            
            if (data.runtimeError) {
                // Real java runtime exception
                writeToConsole(data.runtimeError, "error");
                writeToConsole("[JVM] Process finished with exit code 1 (Crashed).", "error");
                
                fetchGeminiHints(code, null, data.runtimeError);
                resetSimulation();
                isPlaying = false;
                togglePlay();
                return;
            }
            
            // Print stdout output logs
            if (data.output && data.output.trim().length > 0) {
                writeToConsole(data.output.trim(), "success");
            }
            writeToConsole("[JVM] Program execution completed successfully.", "success");
            writeToConsole("[JVM] Process finished with exit code 0.", "success");
            
            fetchGeminiHints(code, null, null);
            resetSimulation();
            isPlaying = false;
            togglePlay();
            return;
        }
    } catch (err) {
        // Fall back to built-in simulated client-side compiler
        writeToConsole("[INFO] Local JDK server not running. Using built-in AST compiler...", "info");
    }

    let compileError = null;
    
    // 1. Standard Class declarations checking
    if (!code.includes("class ")) {
        compileError = "LinkedList.java:1: error: class declaration expected";
    } else {
        const openCurly = (code.match(/\{/g) || []).length;
        const closeCurly = (code.match(/\}/g) || []).length;
        const openParen = (code.match(/\(/g) || []).length;
        const closeParen = (code.match(/\)/g) || []).length;

        if (openCurly !== closeCurly) {
            compileError = "LinkedList.java: error: reached end of file while parsing (curly brace mismatch)";
        } else if (openParen !== closeParen) {
            compileError = "LinkedList.java: error: ';' or ')' expected (parentheses mismatch)";
        } else if (!code.includes("void main") && !code.includes("main(")) {
            compileError = "LinkedList.java: error: Main method not found in class, please define:\n  public static void main(String[] args)";
        } else {
            // Semicolon, duplicate variables, type mismatch, and undefined symbol inspections
            const lines = code.split("\n");
            const declaredVars = new Set(["curr", "head", "next", "queue", "stack", "arr", "list", "System", "i", "sum", "val", "data"]);
            
            for (let idx = 0; idx < lines.length; idx++) {
                const line = lines[idx].trim();
                if (line.length === 0 || line.startsWith("//") || line.startsWith("/*") || line.startsWith("*")) continue;

                // Semicolon checks
                if (!line.startsWith("class") && 
                    !line.startsWith("void") && 
                    !line.startsWith("if") && 
                    !line.startsWith("while") && 
                    !line.startsWith("for") && 
                    !line.startsWith("public") && 
                    !line.startsWith("private") && 
                    !line.startsWith("static") && 
                    !line.endsWith("{") && 
                    !line.endsWith("}") && 
                    !line.endsWith(";") && 
                    !line.startsWith("} else")) {
                    compileError = `LinkedList.java:${idx + 1}: error: ';' expected`;
                    break;
                }

                // Duplicate variables check
                const varDeclMatch = line.match(/(?:int|String|char|double|boolean|ArrayList|LinkedList|Stack|Queue)\s+([A-Za-z0-9_]+)/);
                if (varDeclMatch && varDeclMatch[1]) {
                    const varName = varDeclMatch[1];
                    if (declaredVars.has(varName) && varName !== "curr" && varName !== "head" && varName !== "next" && varName !== "i" && varName !== "sum") {
                        compileError = `LinkedList.java:${idx + 1}: error: variable ${varName} is already defined in method main`;
                        break;
                    }
                    declaredVars.add(varName);
                }

                // Type conversion checks
                if (line.match(/int\s+[A-Za-z0-9_]+\s*=\s*"([^"]*)"/)) {
                    compileError = `LinkedList.java:${idx + 1}: error: incompatible types: String cannot be converted to int`;
                    break;
                }
                if (line.match(/String\s+[A-Za-z0-9_]+\s*=\s*([0-9]+)/)) {
                    compileError = `LinkedList.java:${idx + 1}: error: incompatible types: int cannot be converted to String`;
                    break;
                }

                // Cannot find symbol check
                const assignMatch = line.match(/^([A-Za-z0-9_]+)\s*=/);
                if (assignMatch && assignMatch[1]) {
                    const varName = assignMatch[1];
                    if (!declaredVars.has(varName)) {
                        compileError = `LinkedList.java:${idx + 1}: error: cannot find symbol\n  symbol:   variable ${varName}`;
                        break;
                    }
                }
            }
        }
    }
    
    // Compilation errors
    if (compileError) {
        writeToConsole(compileError, "error");
        writeToConsole("[ERROR] Compilation failed: 1 error encountered.", "error");
        
        fetchGeminiHints(code, compileError, null);
        return;
    }
    
    writeToConsole("[SUCCESS] Compilation completed successfully.", "success");
    writeToConsole("[INFO] Launching JVM runner...", "info");
    
    // Rebuild active visualizer traces
    hasCompiled = true;
    rebuildExecutionTrace(code);
    
    // Scan steps to detect crashes and errors dynamically
    let runtimeError = null;
    const steps = getSteps();
    const crashStep = steps.find(s => s.vars && Object.values(s.vars).some(v => typeof v === 'string' && (v.includes("crashed") || v.includes("null (crashed)"))));
    
    if (crashStep) {
        isBuggy = true;
        if (currentTraceType === "array") {
            runtimeError = `java.lang.ArrayIndexOutOfBoundsException: Index out of bounds at Array.access (${crashStep.line})`;
        } else if (currentTraceType === "string") {
            runtimeError = `java.lang.StringIndexOutOfBoundsException: String index out of range at String.charAt (${crashStep.line})`;
        } else if (currentTraceType === "arraylist") {
            runtimeError = `java.lang.IndexOutOfBoundsException at ArrayList.get (${crashStep.line})`;
        } else if (currentTraceType === "stack") {
            runtimeError = `java.util.EmptyStackException at Stack.pop (${crashStep.line})`;
        } else if (currentTraceType === "queue" || currentTraceType === "linkedlist_collection") {
            runtimeError = `java.util.NoSuchElementException at Queue.dequeue (${crashStep.line})`;
        } else {
            runtimeError = `java.lang.NullPointerException: Cannot read field "next" because "curr" is null at LinkedList.insertAtIndex (LinkedList.java:${crashStep.line})`;
        }
    } else {
        isBuggy = false;
    }
        
    fetchGeminiHints(code, null, runtimeError);
    
    resetSimulation();
    
    isPlaying = false;
    togglePlay();
}

// Detect active structure trace type from code keywords
function detectTraceType(code) {
    const cleanCode = code.replace(/String\s*\[\s*\]\s*args/g, "");
    const lowerCleanCode = cleanCode.toLowerCase();
    
    // 1. Custom Node-based LinkedList (Check first to avoid overlaps)
    if (cleanCode.includes("class LinkedList") || cleanCode.includes("Node ") || cleanCode.includes(".next") || cleanCode.includes("head")) {
        // But make sure it isn't collections LinkedList
        if (!cleanCode.includes("LinkedList<") && !cleanCode.includes("new LinkedList<") && !cleanCode.includes("new LinkedList(")) {
            return "linkedlist";
        }
    }
    
    // 2. Stack
    if (lowerCleanCode.includes("stack") || cleanCode.includes(".push(") || cleanCode.includes(".pop(")) {
        return "stack";
    }
    
    // 3. Queue
    if (lowerCleanCode.includes("queue") || lowerCleanCode.includes("deque") || cleanCode.includes(".enqueue(") || cleanCode.includes(".dequeue(")) {
        return "queue";
    }
    
    // 4. LinkedList Collection
    if (cleanCode.includes("LinkedList<") || (cleanCode.includes("LinkedList") && (cleanCode.includes(".add") || cleanCode.includes(".remove") || cleanCode.includes("new LinkedList")))) {
        return "linkedlist_collection";
    }
    
    // 5. ArrayList
    if (cleanCode.includes("ArrayList") || cleanCode.includes("new ArrayList") || (cleanCode.includes("List<") && !cleanCode.includes("LinkedList"))) {
        return "arraylist";
    }
    
    // 6. Strings (must contain String declarations or string methods)
    if (cleanCode.includes("String ") || cleanCode.includes("String\t") || cleanCode.includes(".charAt") || cleanCode.includes(".length()") || cleanCode.includes("substring")) {
        return "string";
    }
    
    // 7. Arrays
    if (cleanCode.includes("[]") || lowerCleanCode.includes("arr")) {
        return "array";
    }
    
    return "linkedlist";
}

// Generate traces dynamically based on editor structures
function rebuildExecutionTrace(code) {
    if (hasCompiled) {
        const placeholder = document.getElementById("visualizerPlaceholder");
        const body = document.getElementById("visualizerBody");
        const footer = document.getElementById("visualizerFooter");
        if (placeholder) placeholder.classList.add("hidden");
        if (body) body.classList.remove("hidden");
        if (footer) footer.classList.remove("hidden");
    }
    
    currentTraceType = detectTraceType(code);
    
    if (currentTraceType === "stack") {
        activeTraceSteps = generateStackTrace(code);
    } else if (currentTraceType === "queue") {
        activeTraceSteps = generateQueueTrace(code);
    } else if (currentTraceType === "arraylist") {
        activeTraceSteps = generateArrayListTrace(code);
    } else if (currentTraceType === "linkedlist_collection") {
        activeTraceSteps = generateLinkedListCollectionTrace(code);
    } else if (currentTraceType === "string") {
        activeTraceSteps = generateStringTrace(code);
    } else if (currentTraceType === "array") {
        activeTraceSteps = generateArrayTrace(code);
    } else {
        if (code.includes("curr.next != null") || code.includes("curr != null && curr.next != null")) {
            isBuggy = false;
            activeTraceSteps = generateLinkedListTrace(code, false);
        } else {
            isBuggy = true;
            activeTraceSteps = generateLinkedListTrace(code, true);
        }
    }
    updateFooterMetadata();
}

const topicMeta = {
    string: { topic: "String Processing", diff: "Easy", diffClass: "text-easy", concept: "String Indexing" },
    arraylist: { topic: "ArrayList Collection", diff: "Easy", diffClass: "text-easy", concept: "Dynamic Sizing" },
    linkedlist_collection: { topic: "LinkedList Collection", diff: "Medium", diffClass: "text-medium", concept: "List Nodes" },
    array: { topic: "Arrays", diff: "Easy", diffClass: "text-easy", concept: "Linear Iteration" },
    stack: { topic: "Stack Structure", diff: "Medium", diffClass: "text-medium", concept: "LIFO Operations" },
    queue: { topic: "Queue Structure", diff: "Medium", diffClass: "text-medium", concept: "FIFO Buffers" },
    linkedlist: { topic: "Linked List", diff: "Medium", diffClass: "text-medium", concept: "Pointer Manipulation" }
};

function updateFooterMetadata() {
    updateFooterMetadataForType(currentTraceType);
}

function updateFooterMetadataForType(type) {
    const meta = topicMeta[type] || topicMeta.linkedlist;
    const topicEl = document.getElementById("footerTopic");
    const diffEl = document.getElementById("footerDifficulty");
    const conceptEl = document.getElementById("footerConcept");
    
    if (topicEl && topicEl.innerText !== meta.topic) {
        topicEl.innerText = meta.topic;
        topicEl.style.animation = "none";
        setTimeout(() => topicEl.style.animation = "textGlowFade 0.6s ease", 10);
    }
    if (conceptEl && conceptEl.innerText !== meta.concept) {
        conceptEl.innerText = meta.concept;
        conceptEl.style.animation = "none";
        setTimeout(() => conceptEl.style.animation = "textGlowFade 0.6s ease", 10);
    }
    if (diffEl && diffEl.innerText !== meta.diff) {
        diffEl.innerText = meta.diff;
        diffEl.className = "bar-val " + meta.diffClass;
        diffEl.style.animation = "none";
        setTimeout(() => diffEl.style.animation = "textGlowFade 0.6s ease", 10);
    }
}

// 1a. String trace generator
function generateStringTrace(code) {
    const lines = code.split("\n");
    let initLine = 1;
    let loopLine = 2;
    let accessLine = 3;
    
    lines.forEach((l, idx) => {
        const line = l.trim();
        if (line.includes("String") && line.includes("=")) initLine = idx + 1;
        if (line.startsWith("for") || line.startsWith("while")) loopLine = idx + 1;
        if (line.includes("charAt") || line.includes("substring")) accessLine = idx + 1;
    });

    let strVal = "hello";
    const strMatch = code.match(/String\s+[A-Za-z0-9_]+\s*=\s*"([^"]+)"/);
    if (strMatch && strMatch[1]) strVal = strMatch[1];

    const chars = strVal.split("");
    const isOutOfBounds = code.includes("<=") || code.includes("i <= ");
    const trace = [];

    trace.push({
        line: initLine,
        operation: "String Initialization",
        explanation: `String variable is initialized with literal: <code>"${strVal}"</code>. Length: ${strVal.length}.`,
        vars: { str: `"${strVal}"` },
        render: () => renderArrayUI(chars, -1, false)
    });

    const loopLimit = isOutOfBounds ? chars.length : chars.length - 1;

    for (let i = 0; i <= loopLimit; i++) {
        const isTrue = i < chars.length;

        trace.push({
            line: loopLine,
            operation: `Loop Condition Check (i = ${i})`,
            explanation: `Evaluating loop boundary: Is index <code>i</code> (${i}) less than string length (${chars.length})? Condition is <b>${isTrue ? 'TRUE' : 'FALSE'}</b>.`,
            vars: { str: `"${strVal}"`, i: i },
            render: () => renderArrayUI(chars, i, false)
        });

        if (!isTrue) {
            trace.push({
                line: accessLine,
                operation: "StringIndexOutOfBoundsException",
                explanation: `<b>CRASH DETECTED:</b> StringIndexOutOfBoundsException. Attempted to read char at index <code>${i}</code> on string of length <code>${chars.length}</code>.`,
                vars: { str: `"${strVal}"`, i: i },
                render: () => {
                    renderArrayUI(chars, i, false);
                    const cells = document.querySelectorAll(".array-cell");
                    if (cells[i]) {
                        cells[i].style.borderColor = "var(--accent-red)";
                        cells[i].style.boxShadow = "0 0 15px rgba(239, 68, 68, 0.4)";
                    }
                    setMonacoCrashHighlight(accessLine, accessLine);
                    document.getElementById("coachErrorBox").classList.remove("hidden");
                    const errTitle = document.querySelector("#coachErrorBox .crash-title");
                    const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                    if (errTitle && errMsg) {
                        errTitle.innerText = "StringIndexOutOfBoundsException";
                        errMsg.innerHTML = `String index out of range: ${i}.<br>Length of string is ${chars.length}.`;
                    }
                }
            });
            break;
        }

        trace.push({
            line: accessLine,
            operation: `str.charAt(${i})`,
            explanation: `Reading character at index <code>${i}</code>. Value returned: <code>'${chars[i]}'</code>.`,
            vars: { str: `"${strVal}"`, i: i, c: `'${chars[i]}'` },
            render: () => renderArrayUI(chars, i, false)
        });
    }

    if (!isOutOfBounds) {
        trace.push({
            line: loopLine,
            operation: "Loop Terminated",
            explanation: `Index <code>i</code> (${chars.length}) is no longer less than string length (${chars.length}). Loop exits safely.`,
            vars: { str: `"${strVal}"`, i: chars.length },
            render: () => renderArrayUI(chars, -1, false, true)
        });
    }

    return trace;
}

// 1b. ArrayList trace generator
function generateArrayListTrace(code) {
    const lines = code.split("\n");
    const trace = [];
    const operations = [];

    lines.forEach((l, idx) => {
        const line = l.trim();
        if (line.includes("ArrayList") && line.includes("new")) {
            operations.push({ line: idx + 1, type: "init", val: null });
        } else if (line.includes(".add(")) {
            const m = line.match(/\.add\(\s*(?:([0-9]+)|"([^"]*)")\s*\)/);
            const val = m ? (m[1] !== undefined ? parseInt(m[1]) : m[2]) : "A";
            operations.push({ line: idx + 1, type: "add", val: val });
        } else if (line.includes(".remove(")) {
            const m = line.match(/\.remove\(\s*([0-9]+)\s*\)/);
            const idxVal = m ? parseInt(m[1]) : 0;
            operations.push({ line: idx + 1, type: "remove", val: idxVal });
        } else if (line.includes(".get(")) {
            const m = line.match(/\.get\(\s*([0-9]+)\s*\)/);
            const idxVal = m ? parseInt(m[1]) : 0;
            operations.push({ line: idx + 1, type: "get", val: idxVal });
        }
    });

    if (operations.length === 0) {
        operations.push({ line: 6, type: "init", val: null });
        operations.push({ line: 7, type: "add", val: 10 });
        operations.push({ line: 8, type: "add", val: 20 });
        operations.push({ line: 9, type: "remove", val: 0 });
    }

    let list = [];
    operations.forEach(op => {
        if (op.type === "init") {
            trace.push({
                line: op.line,
                operation: "ArrayList Allocation",
                explanation: "An empty ArrayList container is allocated on heap. Default initial capacity is initialized.",
                vars: { list: "[]", size: 0 },
                render: () => renderArrayUI([], -1, false)
            });
        } else if (op.type === "add") {
            list.push(op.val);
            const currentList = [...list];
            trace.push({
                line: op.line,
                operation: `ArrayList.add(${op.val})`,
                explanation: `Value <code>${op.val}</code> is appended to the list. Size increments to ${currentList.length}.`,
                vars: { list: `[${currentList.join(",")}]`, size: currentList.length },
                render: () => renderArrayUI(currentList, currentList.length - 1, true)
            });
        } else if (op.type === "remove") {
            if (op.val < 0 || op.val >= list.length) {
                trace.push({
                    line: op.line,
                    operation: "IndexOutOfBoundsException",
                    explanation: `<b>CRASH DETECTED:</b> IndexOutOfBoundsException. Attempted to remove index <code>${op.val}</code> on ArrayList of size <code>${list.length}</code>.`,
                    vars: { list: `[${list.join(",")}]`, size: list.length },
                    render: () => {
                        renderArrayUI(list, -1, false);
                        setMonacoCrashHighlight(op.line, op.line);
                        document.getElementById("coachErrorBox").classList.remove("hidden");
                        const errTitle = document.querySelector("#coachErrorBox .crash-title");
                        const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                        if (errTitle && errMsg) {
                            errTitle.innerText = "IndexOutOfBoundsException";
                            errMsg.innerHTML = `Index: ${op.val}, Size: ${list.length}`;
                        }
                    }
                });
            } else {
                const removed = list.splice(op.val, 1)[0];
                const currentList = [...list];
                trace.push({
                    line: op.line,
                    operation: `ArrayList.remove(index: ${op.val})`,
                    explanation: `Removed element <code>${removed}</code> at index <code>${op.val}</code>. Remaining elements shift left.`,
                    vars: { list: `[${currentList.join(",")}]`, size: currentList.length, removed: removed },
                    render: () => renderArrayUI(currentList, -1, false)
                });
            }
        } else if (op.type === "get") {
            if (op.val < 0 || op.val >= list.length) {
                trace.push({
                    line: op.line,
                    operation: "IndexOutOfBoundsException",
                    explanation: `<b>CRASH DETECTED:</b> IndexOutOfBoundsException. Attempted to get index <code>${op.val}</code> on ArrayList of size <code>${list.length}</code>.`,
                    vars: { list: `[${list.join(",")}]`, size: list.length },
                    render: () => {
                        renderArrayUI(list, -1, false);
                        setMonacoCrashHighlight(op.line, op.line);
                        document.getElementById("coachErrorBox").classList.remove("hidden");
                        const errTitle = document.querySelector("#coachErrorBox .crash-title");
                        const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                        if (errTitle && errMsg) {
                            errTitle.innerText = "IndexOutOfBoundsException";
                            errMsg.innerHTML = `Index: ${op.val}, Size: ${list.length}`;
                        }
                    }
                });
            } else {
                trace.push({
                    line: op.line,
                    operation: `ArrayList.get(index: ${op.val})`,
                    explanation: `Read value at index <code>${op.val}</code>. Returned: <code>${list[op.val]}</code>.`,
                    vars: { list: `[${list.join(",")}]`, size: list.length, value: list[op.val] },
                    render: () => renderArrayUI(list, op.val, false)
                });
            }
        }
    });

    return trace;
}

// 1c. LinkedList Collection trace generator
function generateLinkedListCollectionTrace(code) {
    const lines = code.split("\n");
    const trace = [];
    const operations = [];

    lines.forEach((l, idx) => {
        const line = l.trim();
        if (line.includes("LinkedList") && line.includes("new")) {
            operations.push({ line: idx + 1, type: "init", val: null });
        } else if (line.includes(".addFirst(")) {
            const m = line.match(/\.addFirst\(\s*(?:([0-9]+)|"([^"]*)")\s*\)/);
            const val = m ? (m[1] !== undefined ? parseInt(m[1]) : m[2]) : "A";
            operations.push({ line: idx + 1, type: "addFirst", val: val });
        } else if (line.includes(".add(")) {
            const m = line.match(/\.add\(\s*(?:([0-9]+)|"([^"]*)")\s*\)/);
            const val = m ? (m[1] !== undefined ? parseInt(m[1]) : m[2]) : "A";
            operations.push({ line: idx + 1, type: "add", val: val });
        } else if (line.includes(".removeFirst()")) {
            operations.push({ line: idx + 1, type: "removeFirst", val: null });
        }
    });

    if (operations.length === 0) {
        operations.push({ line: 6, type: "init", val: null });
        operations.push({ line: 7, type: "add", val: 10 });
        operations.push({ line: 8, type: "add", val: 20 });
        operations.push({ line: 9, type: "removeFirst", val: null });
    }

    let list = [];
    operations.forEach(op => {
        if (op.type === "init") {
            trace.push({
                line: op.line,
                operation: "LinkedList Initialization",
                explanation: "An empty LinkedList structure is allocated. HEAD points to null.",
                vars: { list: "[]", size: 0, head: "null" },
                render: () => renderCanvasNodes([{ id: "null", val: "null", pointers: ["head"] }])
            });
        } else if (op.type === "addFirst") {
            list.unshift(op.val);
            const currentList = [...list];
            trace.push({
                line: op.line,
                operation: `LinkedList.addFirst(${op.val})`,
                explanation: `Value <code>${op.val}</code> is prepended to the head. HEAD shifts to Node ${op.val}.`,
                vars: { list: `[${currentList.join(",")}]`, size: currentList.length, head: `Node(${op.val})` },
                render: () => {
                    const nodes = currentList.map((val, idx) => ({
                        id: `${val}`,
                        val: val,
                        next: idx < currentList.length - 1 ? `${currentList[idx+1]}` : "null",
                        pointers: idx === 0 ? ["head"] : []
                    }));
                    nodes.push({ id: "null", val: "null", pointers: [] });
                    renderCanvasNodes(nodes);
                }
            });
        } else if (op.type === "add") {
            list.push(op.val);
            const currentList = [...list];
            trace.push({
                line: op.line,
                operation: `LinkedList.add(${op.val})`,
                explanation: `Value <code>${op.val}</code> is appended to tail of the list.`,
                vars: { list: `[${currentList.join(",")}]`, size: currentList.length, head: `Node(${currentList[0]})` },
                render: () => {
                    const nodes = currentList.map((val, idx) => ({
                        id: `${val}`,
                        val: val,
                        next: idx < currentList.length - 1 ? `${currentList[idx+1]}` : "null",
                        pointers: idx === 0 ? ["head"] : []
                    }));
                    nodes.push({ id: "null", val: "null", pointers: [] });
                    renderCanvasNodes(nodes);
                }
            });
        } else if (op.type === "removeFirst") {
            if (list.length === 0) {
                trace.push({
                    line: op.line,
                    operation: "NoSuchElementException",
                    explanation: "<b>CRASH DETECTED:</b> NoSuchElementException. Attempted to remove elements from an empty list.",
                    vars: { list: "[]", size: 0, head: "null" },
                    render: () => {
                        renderCanvasNodes([{ id: "null", val: "null", pointers: ["head"], crash: true }]);
                        setMonacoCrashHighlight(op.line, op.line);
                        document.getElementById("coachErrorBox").classList.remove("hidden");
                        const errTitle = document.querySelector("#coachErrorBox .crash-title");
                        const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                        if (errTitle && errMsg) {
                            errTitle.innerText = "NoSuchElementException";
                            errMsg.innerHTML = `Attempted to pop/remove from an empty LinkedList container.`;
                        }
                    }
                });
            } else {
                const removed = list.shift();
                const currentList = [...list];
                trace.push({
                    line: op.line,
                    operation: `LinkedList.removeFirst()`,
                    explanation: `Head node (value <code>${removed}</code>) is detached. HEAD is updated to point to Node <code>${currentList[0] || 'null'}</code>.`,
                    vars: { list: `[${currentList.join(",")}]`, size: currentList.length, removed: removed, head: currentList.length > 0 ? `Node(${currentList[0]})` : "null" },
                    render: () => {
                        if (currentList.length === 0) {
                            renderCanvasNodes([{ id: "null", val: "null", pointers: ["head"] }]);
                        } else {
                              const nodes = currentList.map((val, idx) => ({
                                  id: `${val}`,
                                  val: val,
                                  next: idx < currentList.length - 1 ? `${currentList[idx+1]}` : "null",
                                  pointers: idx === 0 ? ["head"] : []
                              }));
                              nodes.push({ id: "null", val: "null", pointers: [] });
                              renderCanvasNodes(nodes);
                        }
                    }
                });
            }
        }
    });

    return trace;
}

// 1. Array trace generator
function generateArrayTrace(code) {
    const lines = code.split("\n");
    let initLine = 1;
    let loopLine = 2;
    let accessLine = 3;
    
    lines.forEach((l, idx) => {
        const line = l.trim();
        if (line.includes("int[]") || line.includes("arr =")) initLine = idx + 1;
        if (line.startsWith("for") || line.startsWith("while")) loopLine = idx + 1;
        if (line.includes("System.out") || line.includes("sum =") || line.includes("sum +=") || line.includes("arr[")) {
            if (!line.includes("int[]") && !line.startsWith("for") && !line.startsWith("while")) {
                accessLine = idx + 1;
            }
        }
    });

    let arr = [10, 20, 30];
    const arrayMatch = code.match(/(?:int\[\]\s+[A-Za-z0-9_]+\s*=\s*|\{\s*)\{\s*([0-9\s,]+)\s*\}/);
    if (arrayMatch && arrayMatch[1]) {
        arr = arrayMatch[1].split(",").map(n => parseInt(n.trim())).filter(n => !isNaN(n));
    }

    const isOutOfBounds = code.includes("<=") || code.includes("i = arr.length") || code.includes("i <= arr.length");
    const trace = [];
    
    trace.push({
        line: initLine,
        operation: "Array Initialization",
        explanation: `Array variable <code>arr</code> is initialized with values: [${arr.join(", ")}]. Size of array: ${arr.length}.`,
        vars: { arr: `[${arr.join(",")}]` },
        render: () => renderArrayUI(arr, -1, false)
    });

    const loopLimit = isOutOfBounds ? arr.length : arr.length - 1;
    let sum = 0;
    const hasSum = code.includes("sum");
    const hasPrint = code.includes("System.out");

    if (hasSum) {
        trace.push({
            line: initLine,
            operation: "Variable Initialization (sum = 0)",
            explanation: "Variable <code>sum</code> is initialized to 0.",
            vars: { arr: `[${arr.join(",")}]`, sum: 0 },
            render: () => renderArrayUI(arr, -1, false)
        });
    }

    for (let i = 0; i <= loopLimit; i++) {
        const isTrue = i < arr.length;
        
        trace.push({
            line: loopLine,
            operation: `Loop Condition Check (i = ${i})`,
            explanation: `Evaluating loop boundary: Is counter <code>i</code> (${i}) ${isOutOfBounds ? '<=' : '<'} array length (${arr.length})? Condition is <b>${isTrue ? 'TRUE' : 'FALSE'}</b>.`,
            vars: hasSum ? { arr: `[${arr.join(",")}]`, sum: sum, i: i } : { arr: `[${arr.join(",")}]`, i: i },
            render: () => renderArrayUI(arr, i, false)
        });

        if (!isTrue) {
            trace.push({
                line: accessLine,
                operation: "ArrayIndexOutOfBoundsException",
                explanation: `<b>CRASH DETECTED:</b> Attempted to access index <code>${i}</code> on array of length <code>${arr.length}</code> (valid index range: 0 to ${arr.length - 1}).`,
                vars: hasSum ? { arr: `[${arr.join(",")}]`, sum: sum, i: i } : { arr: `[${arr.join(",")}]`, i: i },
                render: () => {
                    renderArrayUI(arr, i, false);
                    const cells = document.querySelectorAll(".array-cell");
                    if (cells[i]) {
                        cells[i].style.borderColor = "var(--accent-red)";
                        cells[i].style.boxShadow = "0 0 15px rgba(239, 68, 68, 0.4)";
                    }
                    setMonacoCrashHighlight(accessLine, accessLine);
                    document.getElementById("coachErrorBox").classList.remove("hidden");
                    const errTitle = document.querySelector("#coachErrorBox .crash-title");
                    const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                    if (errTitle && errMsg) {
                        errTitle.innerText = "ArrayIndexOutOfBoundsException";
                        errMsg.innerHTML = `Attempted to access index ${i} on an array of length ${arr.length}.<br>Valid range is 0 to ${arr.length - 1}.`;
                    }
                }
            });
            break;
        }

        trace.push({
            line: accessLine,
            operation: `Reading arr[${i}]`,
            explanation: `Reading element at index <code>${i}</code>. Value returned is <code>${arr[i]}</code>.`,
            vars: hasSum ? { arr: `[${arr.join(",")}]`, sum: sum, i: i, "arr[i]": arr[i] } : { arr: `[${arr.join(",")}]`, i: i, "arr[i]": arr[i] },
            render: () => renderArrayUI(arr, i, false)
        });

        if (hasSum) {
            const oldSum = sum;
            sum += arr[i];
            trace.push({
                line: accessLine,
                operation: `Updating sum (${oldSum} → ${sum})`,
                explanation: `Adding value <code>${arr[i]}</code> to <code>sum</code>. Variables update: sum goes from ${oldSum} to ${sum}.`,
                vars: { arr: `[${arr.join(",")}]`, sum: sum, i: i },
                render: () => renderArrayUI(arr, i, true)
            });
        }

        if (hasPrint) {
            trace.push({
                line: accessLine,
                operation: `Print Output`,
                explanation: `System printed value <code>${hasSum ? sum : arr[i]}</code> to standard output stream.`,
                vars: hasSum ? { arr: `[${arr.join(",")}]`, sum: sum, i: i } : { arr: `[${arr.join(",")}]`, i: i },
                render: () => {
                    renderArrayUI(arr, i, false);
                    writeToConsole(hasSum ? String(sum) : String(arr[i]), "success");
                }
            });
        }
    }

    if (!isOutOfBounds) {
        trace.push({
            line: loopLine,
            operation: "Loop Terminated",
            explanation: `Counter <code>i</code> (${arr.length}) is no longer less than array length (${arr.length}). Loop exits safely.`,
            vars: hasSum ? { arr: `[${arr.join(",")}]`, sum: sum, i: arr.length } : { arr: `[${arr.join(",")}]`, i: arr.length },
            render: () => renderArrayUI(arr, -1, false, true)
        });
    }

    return trace;
}

// 2. Stack trace generator
function generateStackTrace(code) {
    const lines = code.split("\n");
    const trace = [];
    const operations = [];
    
    lines.forEach((l, idx) => {
        const line = l.trim();
        if (line.includes("Stack") || line.includes("stack =")) {
            operations.push({ line: idx + 1, type: "init", val: null });
        } else if (line.includes("stack.push(")) {
            const m = line.match(/stack\.push\(\s*(?:([0-9]+)|"([^"]*)")\s*\)/);
            const val = m ? (m[1] !== undefined ? parseInt(m[1]) : m[2]) : "A";
            operations.push({ line: idx + 1, type: "push", val: val });
        } else if (line.includes("stack.pop()")) {
            operations.push({ line: idx + 1, type: "pop", val: null });
        }
    });

    if (operations.length === 0) {
        operations.push({ line: 6, type: "init", val: null });
        operations.push({ line: 7, type: "push", val: 10 });
        operations.push({ line: 8, type: "push", val: 20 });
        operations.push({ line: 9, type: "pop", val: null });
    }

    let stack = [];
    operations.forEach(op => {
        if (op.type === "init") {
            trace.push({
                line: op.line,
                operation: "Stack Initialization",
                explanation: "An empty Stack memory buffer is allocated on the heap. Ready for operations.",
                vars: { stack: "[]", size: 0 },
                render: () => renderStackUI([])
            });
        } else if (op.type === "push") {
            stack.push(op.val);
            const currentStack = [...stack];
            trace.push({
                line: op.line,
                operation: `Push Operation (${op.val})`,
                explanation: `Value <code>${op.val}</code> is appended to the top of the stack. Stack grows.`,
                vars: { stack: `[${currentStack.join(",")}]`, size: currentStack.length, top: op.val },
                render: () => renderStackUI(currentStack)
            });
        } else if (op.type === "pop") {
            if (stack.length === 0) {
                trace.push({
                    line: op.line,
                    operation: "EmptyStackException",
                    explanation: "<b>CRASH DETECTED:</b> Attempted to pop from an empty stack buffer. Stack is empty.",
                    vars: { stack: "[]", size: 0, top: "null" },
                    render: () => {
                        renderStackUI([]);
                        setMonacoCrashHighlight(op.line, op.line);
                        document.getElementById("coachErrorBox").classList.remove("hidden");
                        const errTitle = document.querySelector("#coachErrorBox .crash-title");
                        const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                        if (errTitle && errMsg) {
                            errTitle.innerText = "EmptyStackException";
                            errMsg.innerHTML = `Attempted to pop from an empty Stack container.<br>Verify if stack size is greater than 0 before popping.`;
                        }
                    }
                });
            } else {
                const popped = stack.pop();
                const currentStack = [...stack];
                trace.push({
                    line: op.line,
                    operation: `Pop Operation (popped: ${popped})`,
                    explanation: `Value <code>${popped}</code> is popped from the top of the stack. Top element updates to <code>${currentStack[currentStack.length - 1] || 'null'}</code>.`,
                    vars: { stack: `[${currentStack.join(",")}]`, size: currentStack.length, popped: popped, top: currentStack[currentStack.length - 1] || 'null' },
                    render: () => renderStackUI(currentStack)
                });
            }
        }
    });

    return trace;
}

// 3. Queue trace generator
function generateQueueTrace(code) {
    const lines = code.split("\n");
    const trace = [];
    const operations = [];
    
    lines.forEach((l, idx) => {
        const line = l.trim();
        if (line.includes("Queue") || line.includes("queue =")) {
            operations.push({ line: idx + 1, type: "init", val: null });
        } else if (line.includes("queue.enqueue(")) {
            const m = line.match(/queue\.enqueue\(\s*(?:([0-9]+)|"([^"]*)")\s*\)/);
            const val = m ? (m[1] !== undefined ? parseInt(m[1]) : m[2]) : "A";
            operations.push({ line: idx + 1, type: "enqueue", val: val });
        } else if (line.includes("queue.dequeue()")) {
            operations.push({ line: idx + 1, type: "dequeue", val: null });
        }
    });

    if (operations.length === 0) {
        operations.push({ line: 6, type: "init", val: null });
        operations.push({ line: 7, type: "enqueue", val: 10 });
        operations.push({ line: 8, type: "enqueue", val: 20 });
        operations.push({ line: 9, type: "dequeue", val: null });
    }

    let queue = [];
    operations.forEach(op => {
        if (op.type === "init") {
            trace.push({
                line: op.line,
                operation: "Queue Initialization",
                explanation: "An empty Queue is initialized. Operating under FIFO principles.",
                vars: { queue: "[]", size: 0, front: -1, rear: -1 },
                render: () => renderQueueUI([])
            });
        } else if (op.type === "enqueue") {
            queue.push(op.val);
            const currentQueue = [...queue];
            trace.push({
                line: op.line,
                operation: `Enqueue Operation (${op.val})`,
                explanation: `Value <code>${op.val}</code> enqueued to rear of the Queue.`,
                vars: { queue: `[${currentQueue.join(",")}]`, size: currentQueue.length, front: 0, rear: currentQueue.length - 1 },
                render: () => renderQueueUI(currentQueue, 0, currentQueue.length - 1)
            });
        } else if (op.type === "dequeue") {
            if (queue.length === 0) {
                trace.push({
                    line: op.line,
                    operation: "NoSuchElementException",
                    explanation: "<b>CRASH DETECTED:</b> Attempted to dequeue from an empty Queue buffer.",
                    vars: { queue: "[]", size: 0, front: -1, rear: -1 },
                    render: () => {
                        renderQueueUI([]);
                        setMonacoCrashHighlight(op.line, op.line);
                        document.getElementById("coachErrorBox").classList.remove("hidden");
                        const errTitle = document.querySelector("#coachErrorBox .crash-title");
                        const errMsg = document.querySelector("#coachErrorBox .crash-msg");
                        if (errTitle && errMsg) {
                            errTitle.innerText = "NoSuchElementException";
                            errMsg.innerHTML = `Attempted to dequeue from an empty Queue container.<br>Ensure size is greater than 0 before calling dequeue.`;
                        }
                    }
                });
            } else {
                const popped = queue.shift();
                const currentQueue = [...queue];
                trace.push({
                    line: op.line,
                    operation: `Dequeue Operation (dequeued: ${popped})`,
                    explanation: `Value <code>${popped}</code> dequeued from Front. Front shifts.`,
                    vars: { queue: `[${currentQueue.join(",")}]`, size: currentQueue.length, dequeued: popped, front: currentQueue.length > 0 ? 0 : -1, rear: currentQueue.length > 0 ? currentQueue.length - 1 : -1 },
                    render: () => renderQueueUI(currentQueue, currentQueue.length > 0 ? 0 : -1, currentQueue.length > 0 ? currentQueue.length - 1 : -1)
                });
            }
        }
    });

    return trace;
}

// Draw Array UI
function renderArrayUI(arr, activeIdx, isWrite, allGreen = false) {
    const visualHeap = document.getElementById("visualHeap");
    visualHeap.innerHTML = "";
    
    const container = document.createElement("div");
    container.className = "array-container";
    
    const cellsDiv = document.createElement("div");
    cellsDiv.className = "array-cells";
    
    arr.forEach((val, idx) => {
        const cell = document.createElement("div");
        cell.className = "array-cell";
        cell.innerHTML = `${val} <span class="index-lbl">${idx}</span>`;
        
        if (idx === activeIdx) {
            cell.className += isWrite ? " active-write" : " active-read";
        }
        if (allGreen) {
            cell.style.borderColor = "var(--accent-green)";
            cell.style.boxShadow = "0 0 10px rgba(16, 185, 129, 0.2)";
        }
        cellsDiv.appendChild(cell);
    });
    
    container.appendChild(cellsDiv);
    
    if (activeIdx >= 0) {
        const pointers = document.createElement("div");
        pointers.className = "array-pointers";
        pointers.innerHTML = `<span class="pointer-badge curr" style="background-color: var(--accent-purple);">i = ${activeIdx}</span>`;
        container.appendChild(pointers);
    }
    
    visualHeap.appendChild(container);
}

// Draw Stack UI
function renderStackUI(items) {
    const visualHeap = document.getElementById("visualHeap");
    visualHeap.innerHTML = "";
    
    const container = document.createElement("div");
    container.className = "stack-container";
    
    items.forEach((val, idx) => {
        const plate = document.createElement("div");
        plate.className = "stack-plate";
        plate.innerText = val;
        
        if (idx === items.length - 1) {
            plate.classList.add("top-plate");
            plate.innerHTML = `${val} <span class="stack-lbl">Top</span>`;
        }
        container.appendChild(plate);
    });
    
    if (items.length === 0) {
        const emptyMsg = document.createElement("div");
        emptyMsg.style.color = "var(--text-muted)";
        emptyMsg.style.fontSize = "0.78rem";
        emptyMsg.style.padding = "2rem 0";
        emptyMsg.style.textAlign = "center";
        emptyMsg.innerText = "Stack is Empty";
        container.appendChild(emptyMsg);
    }
    
    visualHeap.appendChild(container);
}

// Draw Queue UI
function renderQueueUI(items, frontIdx = 0, rearIdx = 0) {
    const visualHeap = document.getElementById("visualHeap");
    visualHeap.innerHTML = "";
    
    const container = document.createElement("div");
    container.className = "queue-container";
    
    const cellsDiv = document.createElement("div");
    cellsDiv.className = "queue-cells";
    
    items.forEach((val, idx) => {
        const cell = document.createElement("div");
        cell.className = "queue-cell";
        
        let lblText = "";
        let lblClass = "";
        
        if (items.length === 1) {
            lblText = "Front & Rear";
            lblClass = "front-lbl";
        } else if (idx === 0) {
            lblText = "Front";
            lblClass = "front-lbl";
        } else if (idx === items.length - 1) {
            lblText = "Rear";
            lblClass = "rear-lbl";
        }
        
        cell.innerHTML = `${val} ${lblText ? `<span class="queue-lbl ${lblClass}">${lblText}</span>` : ""}`;
        cellsDiv.appendChild(cell);
    });
    
    if (items.length === 0) {
        const emptyMsg = document.createElement("div");
        emptyMsg.style.color = "var(--text-muted)";
        emptyMsg.style.fontSize = "0.78rem";
        emptyMsg.style.padding = "1rem 2rem";
        emptyMsg.innerText = "Queue is Empty";
        cellsDiv.appendChild(emptyMsg);
    }
    
    container.appendChild(cellsDiv);
    visualHeap.appendChild(container);
}

// Fetch 4 progressive hints from Gemini API
function fetchGeminiHints(code, compileError, runtimeError) {
    const hintsList = document.getElementById("hintsList");
    hintsList.innerHTML = `
        <div class="hint-item active" style="display: flex; flex-direction: row; align-items: center; justify-content: center; text-align: center; gap: 0.75rem; padding: 1.5rem 1rem;">
            <i class="fa-solid fa-spinner fa-spin" style="font-size: 1.1rem; color: var(--accent-purple-glow);"></i>
            <p class="hint-desc" style="font-size: 0.76rem; color: var(--text-secondary); margin: 0;">Gemini is analyzing your execution state to build 4 progressive hints...</p>
        </div>
    `;
    
    // Extract actual text inside console logs marked as error
    const consoleLogsEl = document.getElementById("consoleContent");
    const consoleErrorText = consoleLogsEl 
        ? Array.from(consoleLogsEl.querySelectorAll(".console-text-error")).map(el => el.innerText).join("\n")
        : "";

    let visualStateContext = `Visualizer structure type detected: ${currentTraceType}.\n`;
    const steps = getSteps();
    steps.forEach((s, idx) => {
        visualStateContext += `Step ${idx + 1}: Line ${s.line} - Operation: "${s.operation}" - Variables State: ${JSON.stringify(s.vars)} - Description: "${s.explanation.replace(/<[^>]*>/g, '')}"\n`;
    });
    
    const prompt = `You are a friendly, encouraging programming mentor helping a student learn data structures.
    The student is compiling code inside CodeVista workspace.
    
    STUDENT'S JAVA CODE:
    \`\`\`java
    ${code}
    \`\`\`
    
    EXECUTION RESULTS:
    - Compiler Error: ${compileError || "None"}
    - Runtime Exception: ${runtimeError || "None"}
    - Console Output Error Log: ${consoleErrorText || "None"}
    - Execution States Visualizer context:
    ${visualStateContext}
    
    YOUR GOAL:
    Generate exactly 4 progressive hint objects based on the runtime trace. Do NOT solve the problem or output fixed code blocks for the student.
    
    HINTS STRATEGY:
    ${(compileError || consoleErrorText.includes("[ERROR]")) ? `
    - Hint 1: Explain what the compiler error message "${compileError}" means.
    - Hint 2: Point to the area of code causing the compiler issue.
    - Hint 3: Explain the Java syntax or lexical concept being violated.
    - Hint 4: Guide the user toward correcting the syntax error without writing the final code.
    ` : runtimeError ? `
    - Hint 1: Explain the specific exception (${runtimeError}) that occurred during execution.
    - Hint 2: Identify the specific variable, index value, or operation involved in the crash step.
    - Hint 3: Explain conceptually why this operation failed at runtime (e.g. index limits, empty list boundaries).
    - Hint 4: Guide the student on how to add a check or logic to prevent this crash without writing code.
    ` : `
    - Hint 1: Walkthrough what stage of execution succeeded based on the trace.
    - Hint 2: Explain why the operations and pointers were correct conceptually.
    - Hint 3: Discuss memory safety or boundary limits.
    - Hint 4: Congratulate them on successful compilation and guide them to understand pointer safety.
    `}
    
    - Ensure hints refer to specific visualization states, indexes, or variables.
    - Example: 'Observe how the next pointer changes in Step 2 when Node 20 is inserted.'
    
    Format the response as a JSON object matching this schema:
    {
       "hints": [
          { "level": 1, "text": "hint description text" },
          { "level": 2, "text": "hint description text" },
          { "level": 3, "text": "hint description text" },
          { "level": 4, "text": "hint description text" }
       ]
    }
    `;
    
    // Call local backend server hints proxy
    fetch("http://localhost:8080/hints", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt })
    })
    .then(res => {
        if (!res.ok) throw new Error("Local proxy failure");
        return res.json();
    })
    .then(data => {
        try {
            const resultText = data.candidates[0].content.parts[0].text;
            const parsed = JSON.parse(resultText);
            if (parsed && parsed.hints && parsed.hints.length === 4) {
                hintsData.length = 0;
                parsed.hints.forEach(h => {
                    hintsData.push({ level: h.level, text: h.text });
                });
                unlockedHints = 1;
                renderHint();
            } else {
                throw new Error("Invalid hints length");
            }
        } catch (e) {
            loadFallbackHints(compileError, runtimeError);
        }
    })
    .catch(err => {
        loadFallbackHints(compileError, runtimeError);
    });
}

function loadFallbackHints(compileError, runtimeError) {
    hintsData.length = 0;
    
    // Attempt to extract dynamic line numbers and message context
    let lineNum = null;
    let errorMsg = compileError || "";
    if (compileError) {
        const match = compileError.match(/(?:[A-Za-z0-9_]+)\.java:([0-9]+):\s*error:\s*(.*)/i);
        if (match) {
            lineNum = match[1];
            errorMsg = match[2];
        }
    }

    if (compileError) {
        const lowerMsg = errorMsg.toLowerCase();
        
        if (lowerMsg.includes("';' expected") || lowerMsg.includes("semicolon")) {
            hintsData.push(
                { level: 1, text: `Semicolon Missing: The compiler expects a ';' to end the statement on line ${lineNum || "indicated"}.` },
                { level: 2, text: `Check line ${lineNum || "indicated"}: verify if the statement finishes with a semicolon (;).` },
                { level: 3, text: `In Java, statements like declarations, assigns, or method calls must end with a semicolon.` },
                { level: 4, text: `Locate line ${lineNum || "indicated"} in the IDE and ensure a semicolon (;) terminates your code line.` }
            );
        } else if (lowerMsg.includes("cannot find symbol") || lowerMsg.includes("cannot be resolved")) {
            hintsData.push(
                { level: 1, text: `Unresolved Reference: The compiler cannot find a variable or method on line ${lineNum || "indicated"}.` },
                { level: 2, text: `Check line ${lineNum || "indicated"}: Verify the spelling of the highlighted identifier.` },
                { level: 3, text: `Ensure the variable has been declared and is within scope of the current block.` },
                { level: 4, text: `Verify if you made a typo, case mismatch, or forgot to declare a variable before accessing it.` }
            );
        } else if (lowerMsg.includes("reached end of file") || lowerMsg.includes("expected") || lowerMsg.includes("parsing")) {
            hintsData.push(
                { level: 1, text: `Bracket Mismatch: Unbalanced braces or syntax error detected.` },
                { level: 2, text: `Check the end of your file: an opening bracket '{' was never closed, or there is an extra bracket.` },
                { level: 3, text: `Every class, method, or loop block requires matching pair of curly braces '{' and '}'.` },
                { level: 4, text: `Verify the nesting of curly braces, making sure all class and method scopes close cleanly.` }
            );
        } else if (lowerMsg.includes("incompatible types")) {
            hintsData.push(
                { level: 1, text: `Type Mismatch: Incompatible data assignment detected on line ${lineNum || "indicated"}.` },
                { level: 2, text: `Check line ${lineNum || "indicated"}: you are assigning a value that does not match the variable's declaration.` },
                { level: 3, text: `Ensure that node pointers are assigned to other node pointers, or int values to integers.` },
                { level: 4, text: `Review target variable type declaration on line ${lineNum || "indicated"} and change the value type to match.` }
            );
        } else {
            // General compile error fallback with dynamic line extraction
            hintsData.push(
                { level: 1, text: `Compiler Warning: Javac reported: "${errorMsg}"` },
                { level: 2, text: `Locate line ${lineNum || "indicated"} in your editor code context.` },
                { level: 3, text: `Examine the syntax, typings, or keyword layouts surrounding the line.` },
                { level: 4, text: `Correct the mismatch on line ${lineNum || "indicated"} to clear compilation constraints.` }
            );
        }
    } else if (runtimeError) {
        const lowerMsg = runtimeError.toLowerCase();
        if (lowerMsg.includes("nullpointer")) {
            hintsData.push(
                { level: 1, text: "NullPointerException: You attempted to access a field or method on a null reference." },
                { level: 2, text: "Examine the active stepper variables: your pointer (e.g. curr) went out of bounds and became null." },
                { level: 3, text: "Before calling fields like curr.next, check if curr itself is null in your loop condition." },
                { level: 4, text: "Change the loop conditional checks to stop safely: check both (curr != null && curr.next != null)." }
            );
        } else if (lowerMsg.includes("indexoutofbounds") || lowerMsg.includes("arrayindexoutofbounds")) {
            hintsData.push(
                { level: 1, text: "IndexOutOfBoundsException: Traversal index is outside array boundaries." },
                { level: 2, text: "Ensure the index variable stops before it equals the size/length of the array." },
                { level: 3, text: "In Java, array indexing is 0-indexed, meaning valid indexes range from 0 to length - 1." },
                { level: 4, text: "Review loop boundary conditions: change index comparison checks from '<=' to strictly '<'." }
            );
        } else {
            hintsData.push(
                { level: 1, text: `Runtime Crash: Program threw: "${runtimeError.split('\n')[0]}"` },
                { level: 2, text: "Examine step variables and state visuals just before the crash took place." },
                { level: 3, text: "Check parameter structures, lists references, or indexing safety thresholds." },
                { level: 4, text: "Add null guards or size constraint checks to secure runtime executions." }
            );
        }
    } else {
        hintsData.push(
            { level: 1, text: "Success: Your program compiled and executed cleanly without crashes." },
            { level: 2, text: "Inspect variables state across each visualization step to verify correctness." },
            { level: 3, text: "Verify if your code handles edge cases, such as empty inputs or single-element inputs." },
            { level: 4, text: "Congratulate yourself on safe code design and structural correctness!" }
        );
    }
    unlockedHints = 1;
    renderHint();
}

function writeToConsole(text, type = "info") {
    const consoleContent = document.getElementById("consoleContent");
    const div = document.createElement("div");
    div.className = `console-text-${type}`;
    div.innerHTML = text;
    consoleContent.appendChild(div);
    consoleContent.scrollTop = consoleContent.scrollHeight;
}

function clearConsole() {
    document.getElementById("consoleContent").innerHTML = "";
}

// Monaco Active Line Highlight
function highlightMonacoLine(lineNum) {
    if (!monacoEditor) return;
    
    activeDecorations = monacoEditor.deltaDecorations(activeDecorations, []);
    
    if (lineNum > 0) {
        activeDecorations = monacoEditor.deltaDecorations(activeDecorations, [
            {
                range: new monaco.Range(lineNum, 1, lineNum, 1),
                options: {
                    isWholeLine: true,
                    className: 'monaco-line-active'
                }
            }
        ]);
        monacoEditor.revealLineInCenter(lineNum);
    }
}

// Monaco Exception Crash Highlight
function setMonacoCrashHighlight(line1, line2) {
    if (!monacoEditor) return;
    
    crashDecorations = monacoEditor.deltaDecorations(crashDecorations, [
        {
            range: new monaco.Range(line1, 1, line1, 1),
            options: { isWholeLine: true, className: 'monaco-line-crash' }
        },
        {
            range: new monaco.Range(line2, 1, line2, 1),
            options: { isWholeLine: true, className: 'monaco-line-crash' }
        }
    ]);
}

function clearMonacoCrashHighlight() {
    if (!monacoEditor) return;
    crashDecorations = monacoEditor.deltaDecorations(crashDecorations, []);
}

// Dynamic visual list node and links builder
function renderCanvasNodes(nodes) {
    const visualHeap = document.getElementById("visualHeap");
    visualHeap.innerHTML = "";
    
    const listRow = document.createElement("div");
    listRow.className = "list-row";
    
    nodes.forEach((node, index) => {
        const nodeWrapper = document.createElement("div");
        nodeWrapper.className = "heap-node-wrapper";
        nodeWrapper.id = `node-${node.id}`;
        
        if (node.pulse) nodeWrapper.classList.add("pulse-highlight");
        if (node.id === "null") nodeWrapper.classList.add("ground-node");
        
        // Pointers
        if (node.pointers && node.pointers.length > 0) {
            const pointersTop = document.createElement("div");
            pointersTop.className = "pointer-slots top";
            
            const badgesDiv = document.createElement("div");
            badgesDiv.className = "pointer-badges";
            node.pointers.forEach(ptr => {
                const badge = document.createElement("span");
                badge.className = `pointer-badge ${ptr.toLowerCase()}`;
                badge.innerText = ptr.toUpperCase();
                badgesDiv.appendChild(badge);
            });
            pointersTop.appendChild(badgesDiv);
            
            const arrowDown = document.createElement("div");
            arrowDown.className = "pointer-arrow-down";
            arrowDown.innerHTML = `↓`;
            pointersTop.appendChild(arrowDown);
            
            nodeWrapper.appendChild(pointersTop);
        }
        
        const nodeBody = document.createElement("div");
        nodeBody.className = "heap-node";
        
        const nodeVal = document.createElement("div");
        nodeVal.className = "node-val";
        nodeVal.innerText = node.val;
        nodeBody.appendChild(nodeVal);
        
        nodeWrapper.appendChild(nodeBody);
        
        // Horizontal Connector Links
        if (index < nodes.length - 1) {
            const arrowDiv = document.createElement("div");
            arrowDiv.className = "node-arrow";
            if (node.next === "20" || node.next === "30") {
                arrowDiv.classList.add("active-link");
            }
            arrowDiv.innerHTML = `<i class="fa-solid fa-arrow-right-long"></i>`;
            nodeWrapper.appendChild(arrowDiv);
        }
        
        listRow.appendChild(nodeWrapper);
    });
    visualHeap.appendChild(listRow);
}

// Progressive hint renderer (incorporates inline feedback inputs)
function renderHint() {
    const hintsList = document.getElementById("hintsList");
    hintsList.innerHTML = "";
    
    const totalHints = hintsData.length;
    document.getElementById("hintsCountBadge").innerText = `Hint ${unlockedHints} of ${totalHints}`;
    
    hintsData.forEach((hint, idx) => {
        const hintNum = idx + 1;
        const hintItem = document.createElement("div");
        hintItem.className = "hint-item";
        
        if (hintNum === unlockedHints) {
            hintItem.classList.add("active");
            
            // Check feedback response state
            const feedback = hintFeedbackState[hintNum];
            let feedbackHtml = `
                <div class="feedback-prompt">
                    <span>Was this hint useful?</span>
                    <div class="feedback-buttons">
                        <button class="feedback-btn feedback-yes-btn ${feedback === 'helpful' ? 'active-helpful' : ''}" data-hint="${hintNum}">
                            <i class="fa-regular fa-thumbs-up"></i> Yes, this helped me
                        </button>
                        <button class="feedback-btn feedback-no-btn ${feedback === 'not-helpful' ? 'active-unhelpful' : ''}" data-hint="${hintNum}">
                            <i class="fa-regular fa-thumbs-down"></i> No, I still need guidance
                        </button>
                    </div>
                </div>
            `;
            
            // Show inline simplified box if they voted "No, I still need guidance"
            let simplerHtml = "";
            if (feedback === "not-helpful") {
                const simplerText = rephrasedHintsCache[hintNum] || "Simplifying hint...";
                simplerHtml = `
                    <div class="feedback-simpler-box" id="rephraseBox-${hintNum}">
                        <div class="simplification-hdr"><i class="fa-solid fa-wand-magic-sparkles"></i> Simplified Mentor Explanation</div>
                        <p class="simplification-txt">${simplerText}</p>
                    </div>
                `;
            }
            
            hintItem.innerHTML = `
                <div class="hint-item-top">
                    <i class="fa-solid fa-lightbulb"></i> Hint ${hintNum}
                </div>
                <p class="hint-desc">${hint.text}</p>
                ${feedbackHtml}
                ${simplerHtml}
                ${hintNum < totalHints ? `<button class="btn-action" id="btnRevealHint" style="margin-top: 0.75rem;"><i class="fa-solid fa-sparkles"></i> Reveal Next Hint</button>` : ''}
            `;
        } else if (hintNum < unlockedHints) {
            // Unlocked historical cards (display registered check/cross feedback markers)
            const feedback = hintFeedbackState[hintNum];
            let checkIcon = "fa-check";
            if (feedback === "helpful") {
                checkIcon = "fa-check-double";
            } else if (feedback === "not-helpful") {
                checkIcon = "fa-xmark";
            }
            
            hintItem.innerHTML = `
                <div class="hint-item-top">
                    <i class="fa-solid ${checkIcon}"></i> Hint ${hintNum}
                </div>
                <p class="hint-desc">${hint.text}</p>
                ${feedback === "not-helpful" && rephrasedHintsCache[hintNum] ? `
                    <div class="feedback-simpler-box">
                        <div class="simplification-hdr"><i class="fa-solid fa-wand-magic-sparkles"></i> Simplified explanation</div>
                        <p class="simplification-txt">${rephrasedHintsCache[hintNum]}</p>
                    </div>
                ` : ''}
            `;
        } else {
            // Locked placeholders
            hintItem.classList.add("locked");
            hintItem.innerHTML = `
                <div class="hint-item-top">
                    <i class="fa-solid fa-lock"></i> Hint ${hintNum}
                </div>
                <p class="hint-desc text-blur">${hint.text}</p>
            `;
        }
        hintsList.appendChild(hintItem);
    });
    
    // Bind Reveal next hint buttons
    const btn = document.getElementById("btnRevealHint");
    if (btn) {
        btn.addEventListener("click", handleRevealHint);
    }
    
    // Bind feedback option buttons
    document.querySelectorAll(".feedback-yes-btn").forEach(b => {
        b.addEventListener("click", function(e) {
            e.stopPropagation();
            const num = parseInt(this.getAttribute("data-hint"));
            submitHintFeedback(num, "helpful");
        });
    });
    
    document.querySelectorAll(".feedback-no-btn").forEach(b => {
        b.addEventListener("click", function(e) {
            e.stopPropagation();
            const num = parseInt(this.getAttribute("data-hint"));
            submitHintFeedback(num, "not-helpful");
        });
    });
    
    // Sync cell indicators
    updateFeedbackTrackerUI();
}

function handleRevealHint() {
    if (unlockedHints < hintsData.length) {
        unlockedHints++;
        renderHint();
    }
}

// Submit feedback states and call dynamic rephrase engines
function submitHintFeedback(level, feedback) {
    hintFeedbackState[level] = feedback;
    writeToConsole(`[JVM] Feedback submitted for Hint ${level}: ${feedback === "helpful" ? "Helpful" : "Not Helpful"}.`, "info");
    
    if (feedback === "not-helpful" && !rephrasedHintsCache[level]) {
        const originalHintText = hintsData[level - 1].text;
        fetchRephrasedHint(level, originalHintText);
    } else {
        renderHint();
        updateFeedbackTrackerUI();
    }
}

// Fetch simpler rephrase texts from Gemini API
function fetchRephrasedHint(level, originalHint) {
    const key = localStorage.getItem("codevista_gemini_api_key");
    if (!key) {
        // Fallback local description
        rephrasedHintsCache[level] = fallbackRephrased[level] || "Please check your pointers.";
        renderHint();
        updateFeedbackTrackerUI();
        return;
    }
    
    const box = document.getElementById(`rephraseBox-${level}`);
    if (box) {
        box.innerHTML = `
            <div class="simplification-hdr"><i class="fa-solid fa-spinner fa-spin"></i> Simplifying...</div>
            <p class="simplification-txt" style="font-size: 0.74rem;">Gemini is simplifying the hint explanation...</p>
        `;
    }
    
    const code = monacoEditor.getValue();
    
    const prompt = `You are a programming mentor. The student is struggling with Hint Level ${level} for a Linked List insertion problem in Java.
    They voted "No, I still need guidance" indicating the explanation was confusing.
    
    STUDENT CODE:
    ${code}
    
    ORIGINAL HINT:
    "${originalHint}"
    
    YOUR GOAL:
    Rephrase this hint in extremely simple, direct, Gen-Z friendly language. Tell them exactly what variables or pointers (e.g. curr, head) are causing confusion and what to look for. Do NOT output code fixes or direct solutions.
    
    Format the response as a JSON object with a single field "rephrased":
    {
      "rephrased": "your simplified hint text"
    }
    `;
    
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`;
    
    fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
                responseMimeType: "application/json",
                responseSchema: {
                    type: "OBJECT",
                    properties: {
                        rephrased: { type: "STRING" }
                    },
                    required: ["rephrased"]
                }
            }
        })
    })
    .then(res => {
        if (!res.ok) throw new Error();
        return res.json();
    })
    .then(data => {
        try {
            const parsed = JSON.parse(data.candidates[0].content.parts[0].text);
            if (parsed && parsed.rephrased) {
                rephrasedHintsCache[level] = parsed.rephrased;
            } else {
                throw new Error();
            }
        } catch (e) {
            rephrasedHintsCache[level] = fallbackRephrased[level];
        }
        renderHint();
        updateFeedbackTrackerUI();
    })
    .catch(() => {
        rephrasedHintsCache[level] = fallbackRephrased[level];
        renderHint();
        updateFeedbackTrackerUI();
    });
}

// Sync the progress panel feedback checkboxes
function updateFeedbackTrackerUI() {
    const totalHints = hintsData.length;
    for (let i = 1; i <= 4; i++) {
        const cell = document.getElementById(`trackerCell-${i}`);
        if (!cell) continue;
        
        if (i > totalHints) {
            cell.style.display = "none";
            continue;
        } else {
            cell.style.display = "flex";
        }
        
        const state = hintFeedbackState[i];
        if (state === "helpful") {
            cell.innerHTML = `Hint ${i} <span class="status-badge helpful">✓ Helpful</span>`;
        } else if (state === "not-helpful") {
            cell.innerHTML = `Hint ${i} <span class="status-badge not-helpful">✗ Not Helpful</span>`;
        } else {
            if (i <= unlockedHints) {
                cell.innerHTML = `Hint ${i} <span class="status-badge pending">Pending</span>`;
            } else {
                cell.innerHTML = `Hint ${i} <span class="status-badge pending">Locked</span>`;
            }
        }
    }
}

// Render dynamic pagination dots based on step size
function renderDotIndicators(stepsCount) {
    const container = document.getElementById("dotIndicators");
    container.innerHTML = "";
    
    for (let i = 0; i < stepsCount; i++) {
        const dot = document.createElement("div");
        dot.className = "dot-indicator";
        if (i === currentStep) dot.classList.add("active");
        container.appendChild(dot);
    }
}

// Update simulation displays based on active steps
function updateStepUI() {
    const steps = getSteps();
    const currentStepConfig = steps[currentStep];
    
    // Hide error banner initially
    document.getElementById("coachErrorBox").classList.add("hidden");
    clearMonacoCrashHighlight();
    
    // Highlights active line in Monaco
    if (currentStepConfig.line > 0) {
        highlightMonacoLine(currentStepConfig.line);
    } else {
        highlightMonacoLine(0);
    }
    
    // Re-draw linked list / arrays / stacks / queues
    currentStepConfig.render();
    
    // Set headers steps count labels
    document.getElementById("headerStepCounter").innerText = `${currentStep + 1} / ${steps.length}`;
    
    // Operation header boxes
    document.getElementById("operationText").innerText = currentStepConfig.operation;
    
    // Step details descriptions
    document.getElementById("stepDescriptionText").innerHTML = currentStepConfig.explanation;
    
    // Write execution event details to console log
    if (hasCompiled) {
        writeToConsole(`[STEP ${currentStep + 1}] ${currentStepConfig.operation}: ${currentStepConfig.explanation.replace(/<[^>]*>/g, '')}`, "info");
    }
    
    // Output specific error logs in JVM console
    const varsValues = Object.values(currentStepConfig.vars || {});
    const isCrashedStep = varsValues.some(v => typeof v === 'string' && (v.includes("crashed") || v.includes("null (crashed)")));
    if (isCrashedStep && hasCompiled) {
        if (currentTraceType === "array") {
            writeToConsole(`[ERROR] java.lang.ArrayIndexOutOfBoundsException: Index out of bounds at Array.access (Array.java:${currentStepConfig.line})`, "error");
        } else if (currentTraceType === "string") {
            writeToConsole(`[ERROR] java.lang.StringIndexOutOfBoundsException: String index out of range at String.charAt (String.java:${currentStepConfig.line})`, "error");
        } else if (currentTraceType === "arraylist") {
            writeToConsole(`[ERROR] java.lang.IndexOutOfBoundsException at ArrayList.get (ArrayList.java:${currentStepConfig.line})`, "error");
        } else if (currentTraceType === "stack") {
            writeToConsole(`[ERROR] java.util.EmptyStackException at Stack.pop (Stack.java:${currentStepConfig.line})`, "error");
        } else if (currentTraceType === "queue" || currentTraceType === "linkedlist_collection") {
            writeToConsole(`[ERROR] java.util.NoSuchElementException at Queue.dequeue (Queue.java:${currentStepConfig.line})`, "error");
        } else {
            writeToConsole(`[ERROR] java.lang.NullPointerException: Cannot read field "next" because "curr" is null at LinkedList.insertAtIndex (LinkedList.java:${currentStepConfig.line})`, "error");
        }
        writeToConsole("[JVM] Process finished with exit code 1 (Crashed).", "error");
    } else if (currentStep === steps.length - 1 && hasCompiled) {
        if (!isBuggy) {
            writeToConsole(`[JVM] Program execution completed successfully.`, "success");
            writeToConsole("[JVM] Process finished with exit code 0.", "success");
        }
    }
    
    // Dot indicator updates
    renderDotIndicators(steps.length);
    
    // Call live variables state tracker
    updateVariableInspector();
    
    // Update stepper button limits
    document.getElementById("btnPrev").disabled = currentStep === 0;
    document.getElementById("btnNext").disabled = currentStep === steps.length - 1;
}

// Live Variables Scope Inspector (displays current and historical values chain)
function updateVariableInspector() {
    const scopeEl = document.getElementById("variablesScope");
    if (!scopeEl) return;
    scopeEl.innerHTML = "";

    const steps = getSteps();
    
    // 1. Gather all variable names present up to currentStep
    const varNames = new Set();
    for (let i = 0; i <= currentStep; i++) {
        const stepVars = steps[i].vars || {};
        Object.keys(stepVars).forEach(name => varNames.add(name));
    }

    if (varNames.size === 0) {
        scopeEl.innerHTML = `<div style="color: var(--text-muted); font-size: 0.78rem; padding: 0.5rem 0; text-align: center; width: 100%;">No variables in scope yet 🫙</div>`;
        return;
    }

    const emojiMap = {
        sum: "sum ⚡️",
        i: "i 🚀",
        arr: "arr 📦",
        stack: "stack 📚",
        queue: "queue 👥",
        curr: "curr 🎯",
        head: "head 👑",
        newNode: "newNode 🌟"
    };

    // 2. Build history chain for each variable
    varNames.forEach(name => {
        const history = [];
        for (let i = 0; i <= currentStep; i++) {
            const val = steps[i].vars ? steps[i].vars[name] : undefined;
            if (val !== undefined) {
                if (history.length === 0 || history[history.length - 1] !== val) {
                    history.push(val);
                }
            }
        }

        const row = document.createElement("div");
        row.className = "inspector-row";

        const nameLabel = document.createElement("div");
        nameLabel.className = "var-name";
        nameLabel.innerText = emojiMap[name] || `${name} ✨`;

        const chainDiv = document.createElement("div");
        chainDiv.className = "var-chain";

        history.forEach((val, idx) => {
            if (idx > 0) {
                const arrow = document.createElement("span");
                arrow.className = "chain-arrow";
                arrow.innerText = " → ";
                chainDiv.appendChild(arrow);
            }

            const valSpan = document.createElement("span");
            if (idx === history.length - 1) {
                valSpan.className = "var-val-current";
            } else {
                valSpan.className = "var-val-history";
            }
            valSpan.innerText = val;
            chainDiv.appendChild(valSpan);
        });

        row.appendChild(nameLabel);
        row.appendChild(chainDiv);
        scopeEl.appendChild(row);
    });
}

// Controller logic
function handleNext() {
    const steps = getSteps();
    if (currentStep < steps.length - 1) {
        currentStep++;
        updateStepUI();
    }
}

// Prev Controller
function handlePrev() {
    if (currentStep > 0) {
        currentStep--;
        updateStepUI();
    }
}

// Reset Simulation
function resetSimulation() {
    const code = monacoEditor ? monacoEditor.getValue() : defaultJavaCode;
    rebuildExecutionTrace(code);
    
    currentStep = 0;
    unlockedHints = 1;
    renderHint();
    updateStepUI();
}

// Play/Pause Controller
function togglePlay() {
    isPlaying = !isPlaying;
    const btn = document.getElementById("btnRun");
    
    if (isPlaying) {
        btn.innerHTML = `<i class="fa-solid fa-pause"></i> Pause`;
        const steps = getSteps();
        if (currentStep === steps.length - 1) {
            currentStep = 0;
        }
        updateStepUI();
        
        playInterval = setInterval(() => {
            const s = getSteps();
            if (currentStep < s.length - 1) {
                handleNext();
            } else {
                isPlaying = false;
                clearInterval(playInterval);
                btn.innerHTML = `<i class="fa-solid fa-play"></i> Run Code`;
            }
        }, 1500);
    } else {
        btn.innerHTML = `<i class="fa-solid fa-play"></i> Run Code`;
        if (playInterval) clearInterval(playInterval);
        updateStepUI();
    }
}

// Reset button event handler: reverts code and resets stepper
function resetWorkspaceCode(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    if (monacoEditor) {
        monacoEditor.setValue("");
    }
    clearConsole();
    writeToConsole("[JVM] System compiler re-loaded. Code reverted.", "success");
    
    // Hide visualization layout
    hasCompiled = false;
    const placeholder = document.getElementById("visualizerPlaceholder");
    const body = document.getElementById("visualizerBody");
    const footer = document.getElementById("visualizerFooter");
    if (placeholder) placeholder.classList.remove("hidden");
    if (body) body.classList.add("hidden");
    if (footer) footer.classList.add("hidden");

    resetSimulation();
}

// Init Triggers
document.addEventListener("DOMContentLoaded", () => {
    // Stepper bindings
    document.getElementById("btnNext").addEventListener("click", handleNext);
    document.getElementById("btnPrev").addEventListener("click", handlePrev);
    document.getElementById("btnReset").addEventListener("click", resetWorkspaceCode);
    document.getElementById("btnRun").addEventListener("click", compileAndRun);
    
    // Header reset binding
    document.getElementById("btnHeaderReset").addEventListener("click", resetWorkspaceCode);
    
    // Clear console binding
    document.getElementById("btnClearConsole").addEventListener("click", () => {
        clearConsole();
        writeToConsole("[JVM] Console cleared.", "info");
    });
    
    // Theme toggle indicator binding
    document.getElementById("themeToggleBtn").addEventListener("click", function() {
        const isLight = document.body.classList.toggle("light-theme");
        if (monacoEditor) {
            monaco.editor.setTheme(isLight ? 'vs' : 'vs-dark');
        }
        const icon = this.querySelector("i");
        if (icon) {
            if (isLight) {
                icon.className = "fa-solid fa-sun";
                this.title = "Toggle dark theme";
            } else {
                icon.className = "fa-solid fa-moon";
                this.title = "Toggle light theme";
            }
        }
    });
    
    initMonacoEditor();
    renderHint();
    updateStepUI();
    updateFooterMetadata();
    
    // Initialize Workspace Layout Managers
    initWorkspaceManager();
});


function resetLayoutWidths() {
    const container = document.getElementById("layoutContainer");
    if (!container || !editorPanelEl || !visualizerPanelEl || !coachPanelEl) return;
    
    if (window.innerWidth <= 1024) {
        editorPanelEl.style.width = "";
        visualizerPanelEl.style.width = "";
        coachPanelEl.style.width = "";
        return;
    }
    const availableWidth = container.clientWidth - 16; // subtract splitters
    
    editorPanelEl.style.width = (availableWidth * ratioEditor) + "px";
    visualizerPanelEl.style.width = (availableWidth * ratioVisualizer) + "px";
    coachPanelEl.style.width = (availableWidth * ratioCoach) + "px";
    
    editorPanelEl.style.flex = "none";
    visualizerPanelEl.style.flex = "none";
    coachPanelEl.style.flex = "none";
}

// Workspace Window Layout Manager (Resize, Maximize, Collapse, and Drag Swap)
function initWorkspaceManager() {
    const container = document.getElementById("layoutContainer");
    editorPanelEl = document.getElementById("editorPanel");
    visualizerPanelEl = document.getElementById("visualizerPanel");
    coachPanelEl = document.getElementById("coachPanel");
    
    const splitter1 = document.getElementById("splitter-1");
    const splitter2 = document.getElementById("splitter-2");
    
    // 1. Initialize CSS flex layout orders
    editorPanelEl.style.order = "1";
    splitter1.style.order = "2";
    visualizerPanelEl.style.order = "3";
    splitter2.style.order = "4";
    coachPanelEl.style.order = "5";
    
    function updateProportionalRatios() {
        if (window.innerWidth <= 1024) return;
        const total = editorPanelEl.offsetWidth + visualizerPanelEl.offsetWidth + coachPanelEl.offsetWidth;
        if (total > 0) {
            ratioEditor = editorPanelEl.offsetWidth / total;
            ratioVisualizer = visualizerPanelEl.offsetWidth / total;
            ratioCoach = coachPanelEl.offsetWidth / total;
        }
    }
    
    resetLayoutWidths();
    window.addEventListener("resize", () => {
        resetLayoutWidths();
        if (monacoEditor) monacoEditor.layout();
    });
    
    // 3. Mouse split sizing handlers (pixel-based constraints for rigid visibility)
    let activeSplitter = null;
    let startX = 0;
    let startLeftWidth = 0;
    let startRightWidth = 0;
    let leftPanel = null;
    let rightPanel = null;
    
    function startResize(e, splitterId) {
        if (window.innerWidth <= 1024) return;
        e.preventDefault();
        
        activeSplitter = document.getElementById(splitterId);
        activeSplitter.classList.add("active");
        startX = e.clientX;
        
        // Locate current visual neighbors sorted by display order
        const panels = [editor, visualizer, coach].sort((a, b) => parseInt(a.style.order) - parseInt(b.style.order));
        
        if (splitterId === "splitter-1") {
            leftPanel = panels[0];
            rightPanel = panels[1];
        } else {
            leftPanel = panels[1];
            rightPanel = panels[2];
        }
        
        // Prevent sizing collapsed panels
        if (leftPanel.classList.contains("collapsed") || rightPanel.classList.contains("collapsed")) {
            activeSplitter.classList.remove("active");
            activeSplitter = null;
            return;
        }
        
        startLeftWidth = leftPanel.offsetWidth;
        startRightWidth = rightPanel.offsetWidth;
        
        document.addEventListener("mousemove", handleResize);
        document.addEventListener("mouseup", stopResize);
    }
    
    function handleResize(e) {
        if (!activeSplitter) return;
        const dx = e.clientX - startX;
        
        const newLeftWidth = startLeftWidth + dx;
        const newRightWidth = startRightWidth - dx;
        
        const minWidth = 120; // 120px boundary
        
        if (newLeftWidth > minWidth && newRightWidth > minWidth) {
            leftPanel.style.width = newLeftWidth + "px";
            rightPanel.style.width = newRightWidth + "px";
            if (monacoEditor) monacoEditor.layout();
        }
    }
    
    function stopResize() {
        if (activeSplitter) {
            activeSplitter.classList.remove("active");
            activeSplitter = null;
        }
        document.removeEventListener("mousemove", handleResize);
        document.removeEventListener("mouseup", stopResize);
        
        // Sync new proportion ratios
        updateProportionalRatios();
    }
    
    splitter1.addEventListener("mousedown", (e) => startResize(e, "splitter-1"));
    splitter2.addEventListener("mousedown", (e) => startResize(e, "splitter-2"));
    
    // 3.5 Vertical Console resizer handle logic
    const consoleBox = document.getElementById("consoleBox");
    const consoleSplitter = document.getElementById("consoleSplitter");
    
    let activeConsoleSplitter = null;
    let startY = 0;
    let startConsoleHeight = 0;
    
    function startConsoleResize(e) {
        e.preventDefault();
        activeConsoleSplitter = consoleSplitter;
        activeConsoleSplitter.classList.add("active");
        startY = e.clientY;
        startConsoleHeight = consoleBox.offsetHeight;
        
        document.addEventListener("mousemove", handleConsoleResize);
        document.addEventListener("mouseup", stopConsoleResize);
    }
    
    function handleConsoleResize(e) {
        if (!activeConsoleSplitter) return;
        const dy = e.clientY - startY;
        const newHeight = startConsoleHeight - dy;
        
        // Limits console height between 60px and 350px
        if (newHeight >= 60 && newHeight <= 350) {
            consoleBox.style.height = newHeight + "px";
            if (monacoEditor) monacoEditor.layout();
        }
    }
    
    function stopConsoleResize() {
        if (activeConsoleSplitter) {
            activeConsoleSplitter.classList.remove("active");
            activeConsoleSplitter = null;
        }
        document.removeEventListener("mousemove", handleConsoleResize);
        document.removeEventListener("mouseup", stopConsoleResize);
    }
    
    consoleSplitter.addEventListener("mousedown", startConsoleResize);
    
    // 4. Panel Maximize buttons & state synchronizers
    document.querySelectorAll(".btn-maximize").forEach(btn => {
        btn.addEventListener("click", function(e) {
            e.stopPropagation();
            const panel = this.closest(".panel-card");
            
            document.querySelectorAll(".panel-card").forEach(p => {
                if (p !== panel) {
                    p.classList.remove("maximized");
                    const icon = p.querySelector(".btn-maximize i");
                    if (icon) icon.className = "fa-solid fa-expand";
                }
            });
            
            const isMax = panel.classList.toggle("maximized");
            const icon = this.querySelector("i");
            icon.className = isMax ? "fa-solid fa-compress" : "fa-solid fa-expand";
            
            // Sync layout switch bar active state
            deactivateLayoutToolbarButtons();
            if (isMax) {
                if (panel.id === "editorPanel") document.getElementById("layoutBtn-editor").classList.add("active");
                else if (panel.id === "visualizerPanel") document.getElementById("layoutBtn-visualizer").classList.add("active");
                else if (panel.id === "coachPanel") document.getElementById("layoutBtn-coach").classList.add("active");
            } else {
                document.getElementById("layoutBtn-default").classList.add("active");
            }
            if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
        });
    });
    
    // Double click header to maximize
    document.querySelectorAll(".panel-header").forEach(header => {
        header.addEventListener("dblclick", function(e) {
            if (e.target.closest(".window-controls") || e.target.closest(".api-key-input-card")) return;
            const maxBtn = this.querySelector(".btn-maximize");
            if (maxBtn) maxBtn.click();
        });
    });

    // Segmented Layout Toolbar Buttons
    const defaultBtn = document.getElementById("layoutBtn-default");
    const editorBtn = document.getElementById("layoutBtn-editor");
    const visualizerBtn = document.getElementById("layoutBtn-visualizer");
    const coachBtn = document.getElementById("layoutBtn-coach");
    const resetLayoutBtn = document.getElementById("layoutBtn-resetLayout");
    
    function deactivateLayoutToolbarButtons() {
        [defaultBtn, editorBtn, visualizerBtn, coachBtn].forEach(b => b.classList.remove("active"));
    }
    
    defaultBtn.addEventListener("click", () => {
        deactivateLayoutToolbarButtons();
        defaultBtn.classList.add("active");
        
        [editor, visualizer, coach].forEach(p => {
            p.classList.remove("maximized");
            p.classList.remove("collapsed");
            const maxIcon = p.querySelector(".btn-maximize i");
            if (maxIcon) maxIcon.className = "fa-solid fa-expand";
        });
        resetLayoutWidths();
        if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
    });
    
    editorBtn.addEventListener("click", () => {
        deactivateLayoutToolbarButtons();
        editorBtn.classList.add("active");
        
        [visualizer, coach].forEach(p => p.classList.remove("maximized"));
        editor.classList.remove("collapsed");
        editor.classList.add("maximized");
        
        const maxIcon = editor.querySelector(".btn-maximize i");
        if (maxIcon) maxIcon.className = "fa-solid fa-compress";
        
        const visIcon = visualizer.querySelector(".btn-maximize i");
        if (visIcon) visIcon.className = "fa-solid fa-expand";
        const coachIcon = coach.querySelector(".btn-maximize i");
        if (coachIcon) coachIcon.className = "fa-solid fa-expand";
        if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
    });
    
    visualizerBtn.addEventListener("click", () => {
        deactivateLayoutToolbarButtons();
        visualizerBtn.classList.add("active");
        
        [editor, coach].forEach(p => p.classList.remove("maximized"));
        visualizer.classList.remove("collapsed");
        visualizer.classList.add("maximized");
        
        const maxIcon = visualizer.querySelector(".btn-maximize i");
        if (maxIcon) maxIcon.className = "fa-solid fa-compress";
        
        const edIcon = editor.querySelector(".btn-maximize i");
        if (edIcon) edIcon.className = "fa-solid fa-expand";
        const coachIcon = coach.querySelector(".btn-maximize i");
        if (coachIcon) coachIcon.className = "fa-solid fa-expand";
        if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
    });
    
    coachBtn.addEventListener("click", () => {
        deactivateLayoutToolbarButtons();
        coachBtn.classList.add("active");
        
        [editor, visualizer].forEach(p => p.classList.remove("maximized"));
        coach.classList.remove("collapsed");
        coach.classList.add("maximized");
        
        const maxIcon = coach.querySelector(".btn-maximize i");
        if (maxIcon) maxIcon.className = "fa-solid fa-compress";
        
        const edIcon = editor.querySelector(".btn-maximize i");
        if (edIcon) edIcon.className = "fa-solid fa-expand";
        const visIcon = visualizer.querySelector(".btn-maximize i");
        if (visIcon) visIcon.className = "fa-solid fa-expand";
        if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
    });

    resetLayoutBtn.addEventListener("click", () => {
        ratioEditor = 0.35;
        ratioVisualizer = 0.45;
        ratioCoach = 0.20;
        
        // Reset vertical console height
        consoleBox.style.height = "150px";
        
        // Call default layout restore
        defaultBtn.click();
        
        writeToConsole("[JVM] Workspace layout proportion reset to default: IDE (35%), Visualizer (45%), AI Coach (20%).", "success");
    });
    
    // 5. Panel Collapse buttons
    document.querySelectorAll(".btn-collapse").forEach(btn => {
        btn.addEventListener("click", function(e) {
            e.stopPropagation();
            const panel = this.closest(".panel-card");
            
            const isCollapsed = panel.classList.toggle("collapsed");
            if (isCollapsed) {
                panel.setAttribute("data-prev-width", panel.style.width);
                panel.style.width = "48px";
            } else {
                const prev = panel.getAttribute("data-prev-width");
                if (prev && prev !== "48px") {
                    panel.style.width = prev;
                } else {
                    resetLayoutWidths();
                }
            }
            if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
        });
    });
    
    // Click header when collapsed to expand
    [editor, visualizer, coach].forEach(panel => {
        panel.addEventListener("click", function() {
            if (this.classList.contains("collapsed")) {
                this.classList.remove("collapsed");
                const prev = this.getAttribute("data-prev-width");
                if (prev && prev !== "48px") {
                    this.style.width = prev;
                } else {
                    resetLayoutWidths();
                }
                if (monacoEditor) setTimeout(() => monacoEditor.layout(), 100);
            }
        });
    });
    
    // 6. Header Drag and Drop swaps (order value adjustments)
    const panelsList = [editor, visualizer, coach];
    
    panelsList.forEach(panel => {
        panel.addEventListener("dragstart", function(e) {
            if (!e.target.classList.contains("drag-handle") && !e.target.closest(".drag-handle")) {
                e.preventDefault();
                return;
            }
            if (this.classList.contains("maximized")) {
                e.preventDefault();
                return;
            }
            this.classList.add("dragging");
            e.dataTransfer.setData("text/plain", this.id);
        });
        
        panel.addEventListener("dragend", function() {
            this.classList.remove("dragging");
            panelsList.forEach(p => p.classList.remove("drag-over"));
        });
        
        panel.addEventListener("dragover", function(e) {
            e.preventDefault();
            if (e.dataTransfer.types.includes("text/plain") && this.id !== document.querySelector(".dragging")?.id) {
                this.classList.add("drag-over");
            }
        });
        
        panel.addEventListener("dragleave", function() {
            this.classList.remove("drag-over");
        });
        
        panel.addEventListener("drop", function(e) {
            e.preventDefault();
            this.classList.remove("drag-over");
            
            const srcId = e.dataTransfer.getData("text/plain");
            const targetId = this.id;
            
            if (srcId && srcId !== targetId) {
                const srcPanel = document.getElementById(srcId);
                const targetPanel = document.getElementById(targetId);
                
                const srcOrder = srcPanel.style.order;
                const targetOrder = targetPanel.style.order;
                
                srcPanel.style.order = targetOrder;
                targetPanel.style.order = srcOrder;
            }
        });
    });
}
