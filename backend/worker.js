const WebSocket = require('ws');
const readline = require('readline');

class LamportClock {
    constructor() {
        this.counter = 0;
    }
    tick() {
        this.counter++;
        return this.counter;
    }
    update(receivedTime) {
        this.counter = Math.max(this.counter, receivedTime) + 1;
        return this.counter;
    }
    getTime() {
        return this.counter;
    }
}

class TaskNode {
    constructor(task) {
        this.task = task;
        this.dependencies = new Set();
        this.dependents = new Set();
    }
}

class TaskDAG {
    constructor() {
        this.nodes = new Map();
    }

    addTask(task, dependencies = []) {
        if (!task.id) throw new Error('Task must have an ID');
        
        const node = new TaskNode({ ...task, status: 'queued' });
        this.nodes.set(task.id, node);

        dependencies.forEach(depId => {
            if (this.nodes.has(depId)) {
                node.dependencies.add(depId);
                this.nodes.get(depId).dependents.add(task.id);
            }
        });

        if (this.detectCycle(task.id)) {
            this.nodes.delete(task.id);
            throw new Error(`Adding task ${task.id} creates a cycle`);
        }
        
        console.log(`📊 [DAG] Added task ${task.id} with ${dependencies.length} dependencies`);
    }

    detectCycle(taskId, visited = new Set(), recStack = new Set()) {
        if (!visited.has(taskId)) {
            visited.add(taskId);
            recStack.add(taskId);

            const node = this.nodes.get(taskId);
            if (node) {
                for (let dependent of node.dependents) {
                    if (!visited.has(dependent) && this.detectCycle(dependent, visited, recStack)) {
                        return true;
                    } else if (recStack.has(dependent)) {
                        return true;
                    }
                }
            }
        }
        recStack.delete(taskId);
        return false;
    }

    getReadyTasks() {
        return Array.from(this.nodes.values())
            .filter(node => 
                node.task.status === 'queued' &&
                Array.from(node.dependencies).every(depId => {
                    const depNode = this.nodes.get(depId);
                    return depNode && depNode.task.status === 'completed';
                })
            )
            .map(node => node.task);
    }

    markTaskAsRunning(taskId) {
        if (this.nodes.has(taskId)) {
            this.nodes.get(taskId).task.status = 'running';
            console.log(`🏃 [DAG] Task ${taskId} marked as running`);
        }
    }

    markTaskAsCompleted(taskId) {
        if (this.nodes.has(taskId)) {
            this.nodes.get(taskId).task.status = 'completed';
            console.log(`✅ [DAG] Task ${taskId} marked as completed`);
        }
    }

    getTaskDependencies(taskId) {
        if (this.nodes.has(taskId)) {
            return Array.from(this.nodes.get(taskId).dependencies);
        }
        return [];
    }

    getAllTasks() {
        return Array.from(this.nodes.values()).map(node => node.task);
    }
}

class DistributedWorker {
    constructor() {
        this.lamportClock = new LamportClock();
        this.workerId = null;
        this.serverWs = null;
        this.workerServer = null;
        this.peers = new Map();
        this.ring = [];
        this.isMaster = false;
        this.activeTasks = new Map();
        this.load = 0;
        this.taskGraph = null;
        this.rl = null;
        this.electionInProgress = false;
        this.currentElectionId = null;
        this.serverReady = false;
        this.connectionRetries = new Map();
        this.maxRetries = 5;
        this.retryDelay = 2000;
        this.tasksCompleted = 0;
        this.connectToServer();
    }

    connectToServer() {
        console.log('🔄 [WORKER] Connecting to registry...');
        this.serverWs = new WebSocket('ws://localhost:8080');

        this.serverWs.on('open', () => {
            console.log('✅ [WORKER] Connected to registry');
            this.serverWs.send(JSON.stringify({ 
                type: 'register',
                lamportTime: this.lamportClock.tick()
            }));
        });

        this.serverWs.on('message', (data) => {
            try {
                const message = JSON.parse(data);
                this.lamportClock.update(message.lamportTime || 0);
                this.handleServerMessage(message);
            } catch (error) {
                console.error(`❌ [${this.workerId}] Error parsing registry message: ${error.message}`);
                console.error(`❌ [${this.workerId}] Raw message:`, data.toString()); // ✅ LOG RAW MESSAGE
            }
        });

        this.serverWs.on('close', () => {
            console.log('❌ [WORKER] Registry connection lost');
            this.handleServerDisconnection();
        });

        this.serverWs.on('error', (error) => {
            console.error(`❌ [WORKER] Registry connection error: ${error.message}`);
        });
    }

    handleServerDisconnection() {
        console.log('🔄 [WORKER] Attempting to reconnect to registry...');
        setTimeout(() => {
            this.connectToServer();
        }, 3000);
    }

    addMasterTaskWithConfig(config) {
        if (!this.isMaster || !config) return;
        
        // Initialize TaskDAG if not exists
        if (!this.taskGraph) {
            console.log(`🔄 [MASTER ${this.workerId}] Initializing TaskDAG`);
            this.taskGraph = new TaskDAG();
        }
        
        const task = {
            id: config.id || `task-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
            data: config.name || config.data || 'Simple Task',
            name: config.name,
            type: config.type,
            duration: config.duration || Math.floor(Math.random() * 5000) + 5000,
            createdAt: Date.now(),
            dependencies: config.dependencies || [],
            status: 'queued'
        };
        
        console.log(`📝 [MASTER ${this.workerId}] Creating task ${task.id}: "${task.name}" with dependencies: [${task.dependencies.join(', ') || 'none'}]`);
        
        try {
            // Add task to DAG
            this.taskGraph.addTask(task, task.dependencies);
            console.log(`✅ [MASTER ${this.workerId}] Added task ${task.id} to DAG successfully`);
            
            // Notify registry
            if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
                this.serverWs.send(JSON.stringify({
                    type: 'task_created',
                    taskId: task.id,
                    task: task,
                    dependencies: task.dependencies,
                    masterId: this.workerId,
                    lamportTime: this.lamportClock.tick()
                }));
            }
            
            // Start distribution
            setTimeout(() => this.distributeNextTask(), 100);
            
        } catch (error) {
            console.error(`❌ [MASTER ${this.workerId}] Failed to add task ${task.id}: ${error.message}`);
        }
    }

    createWorkflow(workflowConfig) {
        if (!this.isMaster) {
            console.log(`⚠️  [${this.workerId}] Not master, cannot create workflow`);
            return;
        }
        
        // ✅ VALIDATE workflowConfig
        if (!workflowConfig || !Array.isArray(workflowConfig) || workflowConfig.length === 0) {
            console.log(`❌ [MASTER ${this.workerId}] Invalid workflowConfig:`, workflowConfig);
            return;
        }
        
        console.log(`🔄 [MASTER ${this.workerId}] Creating workflow with ${workflowConfig.length} tasks`);
        
        let previousTaskId = null;
        
        workflowConfig.forEach((stepConfig, index) => {
            // ✅ VALIDATE EACH STEP CONFIG
            if (!stepConfig || !stepConfig.type) {
                console.log(`⚠️  [MASTER ${this.workerId}] Invalid step config at index ${index}:`, stepConfig);
                return;
            }
            
            // Handle dependency references
            const dependencies = stepConfig.dependencies || [];
            const resolvedDependencies = dependencies.map(dep => {
                if (dep === stepConfig.type && previousTaskId) {
                    return previousTaskId; // Reference to previous task in workflow
                }
                return dep; // Existing task ID
            });
            
            const taskId = `${stepConfig.type}-${Date.now()}-${index}`;
            const taskConfig = {
                id: taskId,
                name: stepConfig.name || `${stepConfig.type} Task`,
                type: stepConfig.type,
                duration: this.getTaskDurationByType(stepConfig.type),
                dependencies: resolvedDependencies
            };
            
            // Create task with delay to ensure proper ordering
            setTimeout(() => {
                this.addMasterTaskWithConfig(taskConfig);
            }, index * 200);
            
            previousTaskId = taskId;
        });
        
        console.log(`✅ [MASTER ${this.workerId}] Scheduled ${workflowConfig.length} workflow tasks`);
    }

    getTaskDurationByType(type) {
        const durations = {
            'data-processing': 3000,
            'file-upload': 2000,
            'email-send': 1000,
            'report-generate': 5000,
            'backup-create': 4000,
            'image-resize': 2500,
            'database-sync': 3500,
            'api-call': 1500
        };
        return durations[type] || 3000;
    }


    handleServerMessage(message) {
        console.log(`📨 [${this.workerId}] Received server message: ${message.type}`);
        if (message.type === 'dashboard_task_request') {
            console.log(`🔍 [${this.workerId}] Debug - Full message:`, JSON.stringify(message, null, 2));
        }
        switch (message.type) {
            case 'registration_complete':
                this.workerId = message.workerId;
                console.log(`🆔 [${this.workerId}] Registration complete`);
                this.startWorkerServer().then(() => {
                    if (message.existingWorkers && message.existingWorkers.length > 0) {
                        console.log(`🔗 [${this.workerId}] Connecting to existing workers: [${message.existingWorkers.join(', ')}]`);
                        message.existingWorkers.forEach((peerId, index) => {
                            setTimeout(() => this.connectToPeerWithRetry(peerId), (index + 1) * 2000);
                        });
                    }
                });
                break;
            case 'worker_list_update':
                this.updateRing(message.workers);
                break;
            case 'start_election':
                this.handleElectionStart(message);
                break;
            case 'master_update':
                this.handleMasterUpdate(message);
                break;
            case 'task_recovery':
                this.handleTaskRecovery(message);
                break;
            case 'dashboard_task_request':
                try {
                this.handleDashboardTaskRequest(message);
                } catch (error) {
                    console.error(`❌ [${this.workerId}] Error in dashboard task request:`, error.message);
                    console.error(`❌ [${this.workerId}] Message was:`, JSON.stringify(message, null, 2));
                }                
                break;
            default:
                console.log(`⚠️  [${this.workerId}] Unknown registry message: ${message.type}`);
        }
    }

    handleDashboardTaskRequest(data) {
        if (!this.isMaster) {
            console.log(`⚠️  [${this.workerId}] Received dashboard task request but not master`);
            return;
        }
        const { 
        action, 
        burstSize, 
        dependencies = [], 
        requestedBy, 
        taskConfig, 
        workflowType, 
        workflowConfig = [] // ✅ DEFAULT TO EMPTY ARRAY
    } = data;

        // const { action, burstSize, dependencies, requestedBy } = data;
        
        console.log(`📱 [MASTER ${this.workerId}] Dashboard request: ${action} from ${requestedBy}`);
        console.log(`📱 [MASTER ${this.workerId}] Dependencies: [${dependencies?.join(', ') || 'none'}]`);
        
        switch (action) {
            case 'create_single':
                this.addMasterTaskWithDependencies(dependencies || []);
                console.log(`✅ [MASTER ${this.workerId}] Created single task with dependencies: [${dependencies?.join(', ') || 'none'}]`);
                break;
                
            case 'create_burst':
                const size = burstSize || 5;
                for (let i = 0; i < size; i++) {
                    setTimeout(() => {
                        this.addMasterTaskWithDependencies(dependencies || []);
                    }, i * 300);
                }
                console.log(`✅ [MASTER ${this.workerId}] Created task burst (${size} tasks) with dependencies: [${dependencies?.join(', ') || 'none'}]`);
                break;
            
            case 'create_simple':
                this.addMasterTaskWithConfig(taskConfig);
                console.log(`✅ [MASTER ${this.workerId}] Created simple task: ${taskConfig?.name}`);
                break;
                
            case 'create_workflow':
                    if (workflowConfig && Array.isArray(workflowConfig) && workflowConfig.length > 0) {
                    this.createWorkflow(workflowConfig);
                    console.log(`✅ [MASTER ${this.workerId}] Created workflow: ${workflowType} (${workflowConfig.length} tasks)`);
                } else {
                    console.log(`⚠️  [MASTER ${this.workerId}] Invalid or empty workflowConfig provided`);
                }
                break;
                
            default:
                console.log(`⚠️  [MASTER ${this.workerId}] Unknown dashboard action: ${action}`);
        }
    }

    addMasterTaskWithDependencies(dependencies = []) {
        if (!this.isMaster) return;
        
        // Initialize TaskDAG if not exists
        if (!this.taskGraph) {
            console.log(`🔄 [MASTER ${this.workerId}] Initializing TaskDAG`);
            this.taskGraph = new TaskDAG();
        }
        
        const taskId = `task-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
        const task = {
            id: taskId,
            data: `📋 Dashboard Task ${taskId}`,
            createdAt: Date.now(),
            duration: Math.floor(Math.random() * 5000) + 5000,
            dependencies: dependencies,
            status: 'queued'
        };
        
        console.log(`📝 [MASTER ${this.workerId}] Creating task ${taskId} with dependencies: [${dependencies.join(', ') || 'none'}]`);
        
        try {
            // Add task to DAG
            this.taskGraph.addTask(task, task.dependencies);
            console.log(`✅ [MASTER ${this.workerId}] Added task ${taskId} to DAG successfully`);
            
            // Notify registry
            if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
                this.serverWs.send(JSON.stringify({
                    type: 'task_created',
                    taskId: taskId,
                    task: task,
                    dependencies: task.dependencies,
                    masterId: this.workerId,
                    lamportTime: this.lamportClock.tick()
                }));
            }
            
            // Start distribution
            setTimeout(() => this.distributeNextTask(), 100);
            
        } catch (error) {
            console.error(`❌ [MASTER ${this.workerId}] Failed to add task ${taskId}: ${error.message}`);
        }
    }

    distributeNextTask() {
        if (!this.isMaster || !this.taskGraph) return;
        
        const readyTasks = this.taskGraph.getReadyTasks();
        
        if (readyTasks.length === 0) {
            console.log(`⏳ [MASTER ${this.workerId}] No tasks ready for distribution (waiting for dependencies)`);
            return;
        }
        
        const task = readyTasks[0];
        console.log(`🎯 [MASTER ${this.workerId}] Distributing task: ${task.id}`);
        
        // Find least loaded worker
        const availableWorkers = Array.from(this.peers.values())
            .filter(peer => peer.ws.readyState === WebSocket.OPEN && peer.load < 2);
        
        // Include self if available
        if (this.load < 2) {
            availableWorkers.push({ workerId: this.workerId, load: this.load, ws: null });
        }
        
        if (availableWorkers.length === 0) {
            console.log(`⏳ [MASTER ${this.workerId}] No available workers for task ${task.id}`);
            return;
        }
        
        // Sort by load (least loaded first)
        availableWorkers.sort((a, b) => a.load - b.load);
        const targetWorker = availableWorkers[0];
        
        // Mark task as running in DAG
        this.taskGraph.markTaskAsRunning(task.id);
        
        // Assign task
        if (targetWorker.workerId === this.workerId) {
            // Assign to self
            console.log(`📤 [MASTER ${this.workerId}] Assigned task ${task.id} to SELF`);
            this.handleTaskAssignment(task);
        } else {
            // Send task to peer
            targetWorker.ws.send(JSON.stringify({
                type: 'task_assignment',
                task: task,
                lamportTime: this.lamportClock.tick()
            }));
            
            targetWorker.load++;
            console.log(`📤 [MASTER ${this.workerId}] Assigned task ${task.id} to ${targetWorker.workerId}`);
        }
    }

    async startWorkerServer() {
        return new Promise((resolve, reject) => {
            const workerNumber = parseInt(this.workerId.replace('worker', ''));
            const port = 9000 + workerNumber;
            
            try {
                this.workerServer = new WebSocket.Server({ port });
                
                this.workerServer.on('listening', () => {
                    this.serverReady = true;
                    console.log(`🌐 [${this.workerId}] Worker server started on port ${port}`);
                    
                    if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
                        this.serverWs.send(JSON.stringify({
                            type: 'worker_ready',
                            workerId: this.workerId,
                            lamportTime: this.lamportClock.tick()
                        }));
                    }
                    
                    this.startHeartbeat();
                    this.startPeerLoadSync();
                    this.startPeerHealthMonitoring();
                    resolve();
                });
                
                this.workerServer.on('connection', (ws) => {
                    console.log(`🤝 [${this.workerId}] Incoming peer connection`);
                    
                    ws.on('message', (message) => {
                        try {
                            const data = JSON.parse(message);
                            this.lamportClock.update(data.lamportTime || 0);
                            this.handlePeerMessage(data, ws);
                        } catch (error) {
                            console.error(`❌ [${this.workerId}] Error parsing peer message: ${error.message}`);
                        }
                    });
                    
                    ws.on('error', (error) => {
                        console.error(`❌ [${this.workerId}] Peer connection error: ${error.message}`);
                    });
                });
                
                this.workerServer.on('error', (error) => {
                    console.error(`❌ [${this.workerId}] Server error: ${error.message}`);
                    reject(error);
                });
                
            } catch (error) {
                console.error(`❌ [${this.workerId}] Failed to start worker server: ${error.message}`);
                reject(error);
            }
        });
    }

    handleTaskRecovery(data) {
        if (!this.isMaster) {
            console.log(`⚠️  [${this.workerId}] Received recovery data but not master - ignoring`);
            return;
        }
        
        const { systemTasks, ongoingTasks } = data;
        console.log(`🔄 [MASTER ${this.workerId}] Recovering tasks: ${systemTasks?.length || 0} total`);
        
        this.taskGraph = new TaskDAG();
        
        if (systemTasks && Array.isArray(systemTasks)) {
            systemTasks.forEach(task => {
                try {
                    // Only add queued tasks back to DAG
                    if (task.status === 'queued') {
                        this.taskGraph.addTask(task, task.dependencies || []);
                    } else if (task.status === 'completed') {
                        // Add completed tasks too so dependencies work
                        this.taskGraph.addTask(task, task.dependencies || []);
                        this.taskGraph.markTaskAsCompleted(task.id);
                    }
                } catch (error) {
                    console.error(`❌ [MASTER ${this.workerId}] Failed to add task ${task.id} to DAG: ${error.message}`);
                }
            });
        }
        
        console.log(`📋 [MASTER ${this.workerId}] Task recovery complete: ${this.taskGraph.getReadyTasks().length} ready tasks`);
        
        // Start distributing recovered tasks
        setTimeout(() => {
            console.log(`🚀 [MASTER ${this.workerId}] Starting distribution of recovered tasks...`);
            for (let i = 0; i < Math.min(3, this.taskGraph.getReadyTasks().length); i++) {
                setTimeout(() => this.distributeNextTask(), i * 500);
            }
        }, 2000);
    }

    updateRing(workers) {
        const newRing = [...workers].sort();
        if (JSON.stringify(newRing) !== JSON.stringify(this.ring)) {
            const oldRing = [...this.ring];
            this.ring = newRing;
            console.log(`🔄 [${this.workerId}] Ring updated: [${this.ring.join(', ')}] (was: [${oldRing.join(', ')}])`);
            this.connectToNewPeers(oldRing);
            this.cleanupRemovedPeers();
        }
    }

    connectToNewPeers(oldRing) {
        this.ring.forEach((peerId, index) => {
            if (peerId !== this.workerId && !this.peers.has(peerId) && !oldRing.includes(peerId)) {
                setTimeout(() => this.connectToPeerWithRetry(peerId), (index + 1) * 1500 + Math.random() * 1000);
            }
        });
    }

    cleanupRemovedPeers() {
        const currentPeers = Array.from(this.peers.keys());
        currentPeers.forEach(peerId => {
            if (!this.ring.includes(peerId)) {
                console.log(`🧹 [${this.workerId}] Cleaning up connection to removed peer ${peerId}`);
                const peer = this.peers.get(peerId);
                if (peer.ws) peer.ws.close();
                this.peers.delete(peerId);
                this.connectionRetries.delete(peerId);
            }
        });
    }

    connectToPeerWithRetry(peerId, retryCount = 0) {
        if (peerId === this.workerId) return;
        if (this.peers.has(peerId)) {
            console.log(`⚠️  [${this.workerId}] Already connected to ${peerId}`);
            return;
        }
        
        const peerNumber = parseInt(peerId.replace('worker', ''));
        const peerPort = 9000 + peerNumber;
        
        console.log(`🔗 [${this.workerId}] Connecting to peer ${peerId} on port ${peerPort} (attempt ${retryCount + 1})`);
        
        try {
            const peerWs = new WebSocket(`ws://localhost:${peerPort}`);
            
            const connectionTimeout = setTimeout(() => {
                console.log(`⏰ [${this.workerId}] Connection timeout to ${peerId}`);
                peerWs.close();
            }, 8000);
            
            peerWs.on('open', () => {
                clearTimeout(connectionTimeout);
                this.peers.set(peerId, {
                    ws: peerWs,
                    load: 0,
                    lastSeen: Date.now(),
                    connected: true,
                    activeTasks: 0,
                    workerId: peerId
                });
                this.connectionRetries.delete(peerId);
                console.log(`✅ [${this.workerId}] Connected to peer ${peerId} (${this.peers.size} total peers)`);
                this.requestPeerStatus(peerId);
            });
            
            peerWs.on('message', (message) => {
                try {
                    const data = JSON.parse(message);
                    this.lamportClock.update(data.lamportTime || 0);
                    this.handlePeerMessage(data, peerWs);
                } catch (error) {
                    console.error(`❌ [${this.workerId}] Error parsing message from ${peerId}: ${error.message}`);
                }
            });
            
            peerWs.on('close', () => {
                clearTimeout(connectionTimeout);
                this.peers.delete(peerId);
                console.log(`❌ [${this.workerId}] Peer ${peerId} disconnected (${this.peers.size} peers remaining)`);
            });
            
            peerWs.on('error', (error) => {
                clearTimeout(connectionTimeout);
                console.log(`⚠️  [${this.workerId}] Failed to connect to peer ${peerId}: ${error.message}`);
                if (retryCount < this.maxRetries && this.ring.includes(peerId)) {
                    const delay = this.retryDelay * Math.pow(1.5, retryCount);
                    console.log(`🔄 [${this.workerId}] Retrying connection to ${peerId} in ${delay}ms`);
                    setTimeout(() => this.connectToPeerWithRetry(peerId, retryCount + 1), delay);
                } else {
                    console.log(`❌ [${this.workerId}] Max retries reached for peer ${peerId}`);
                    this.connectionRetries.delete(peerId);
                }
            });
            
        } catch (error) {
            console.error(`❌ [${this.workerId}] Error creating connection to ${peerId}: ${error.message}`);
        }
    }

    requestPeerStatus(peerId) {
        const peer = this.peers.get(peerId);
        if (peer && peer.ws.readyState === WebSocket.OPEN) {
            peer.ws.send(JSON.stringify({
                type: 'status_request',
                requesterId: this.workerId,
                lamportTime: this.lamportClock.tick()
            }));
        }
    }

    handlePeerMessage(data, ws) {
        switch (data.type) {
            case 'election':
                this.handleElection(data);
                break;
            case 'leader_announcement':
                this.handleLeaderAnnouncement(data);
                break;
            case 'task_assignment':
                this.handleTaskAssignment(data.task);
                break;
            case 'status_request':
                this.handleStatusRequest(data, ws);
                break;
            case 'status_response':
                this.handleStatusResponse(data);
                break;
            case 'load_update':
                this.handleLoadUpdate(data);
                break;
            case 'task_complete_notification':
                this.handleTaskCompleteNotification(data);
                break;
            case 'ping':
                try {
                    ws.send(JSON.stringify({
                        type: 'pong',
                        workerId: this.workerId,
                        load: this.load,
                        activeTasks: this.activeTasks.size,
                        lamportTime: this.lamportClock.tick()
                    }));
                } catch (error) {
                    console.error(`❌ [${this.workerId}] Failed to respond to ping: ${error.message}`);
                }
                break;
            case 'pong':
                this.handlePong(data);
                break;
            default:
                console.log(`⚠️  [${this.workerId}] Unknown peer message: ${data.type}`);
        }
    }

    handleTaskAssignment(task) {
        console.log(`📋 [${this.workerId}] Received task ${task.id} (duration: ${task.duration}ms)`);
        
        const startTime = Date.now();
        this.activeTasks.set(task.id, { task, startTime });
        this.load++;
        
        // Notify registry task started
        if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
            this.serverWs.send(JSON.stringify({
                type: 'task_started',
                taskId: task.id,
                workerId: this.workerId,
                lamportTime: this.lamportClock.tick()
            }));
        }
        
        this.broadcastLoadUpdate();
        this.reportStatusToRegistry();
        
        // Simulate task processing
        setTimeout(() => {
            const processingTime = Date.now() - startTime;
            this.activeTasks.delete(task.id);
            this.load--;
            this.tasksCompleted++;
            
            console.log(`✅ [${this.workerId}] Completed task ${task.id} in ${processingTime}ms (Load: ${this.load}, Total completed: ${this.tasksCompleted})`);
            
            this.broadcastLoadUpdate();
            
            // Notify registry of completion
            if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
                this.serverWs.send(JSON.stringify({
                    type: 'task_completed',
                    taskId: task.id,
                    workerId: this.workerId,
                    processingTime: processingTime,
                    lamportTime: this.lamportClock.tick()
                }));
            }
            
            // Notify master if we're not the master
            if (!this.isMaster) {
                this.notifyMasterTaskComplete(task.id, processingTime);
            } else {
                // If we are master, mark as completed in DAG and distribute next
                this.taskGraph.markTaskAsCompleted(task.id);
                setTimeout(() => this.distributeNextTask(), 100);
            }
            
        }, task.duration);
    }

    notifyMasterTaskComplete(taskId, processingTime) {
        // Notify all peers (including master) about task completion
        this.peers.forEach((peer, peerId) => {
            if (peer.ws.readyState === WebSocket.OPEN) {
                peer.ws.send(JSON.stringify({
                    type: 'task_complete_notification',
                    taskId: taskId,
                    workerId: this.workerId,
                    processingTime: processingTime,
                    lamportTime: this.lamportClock.tick()
                }));
            }
        });
    }

    handleTaskCompleteNotification(data) {
        const { taskId, workerId, processingTime } = data;
        
        if (this.peers.has(workerId)) {
            const peer = this.peers.get(workerId);
            peer.load = Math.max(0, peer.load - 1);
            peer.lastSeen = Date.now();
            console.log(`📋 [${this.workerId}] Peer ${workerId} completed task ${taskId} in ${processingTime}ms (New load: ${peer.load}/2)`);
        }
        
        if (this.isMaster && this.taskGraph) {
            this.taskGraph.markTaskAsCompleted(taskId);
            console.log(`👑 [MASTER ${this.workerId}] Noted task completion: ${taskId} by ${workerId}`);
            setTimeout(() => this.distributeNextTask(), 100);
        }
    }

    handleStatusRequest(data, ws) {
        ws.send(JSON.stringify({
            type: 'status_response',
            workerId: this.workerId,
            load: this.load,
            activeTasks: this.activeTasks.size,
            isMaster: this.isMaster,
            lamportTime: this.lamportClock.tick()
        }));
    }

    handleStatusResponse(data) {
        const { workerId, load, activeTasks, isMaster } = data;
        if (this.peers.has(workerId)) {
            const peer = this.peers.get(workerId);
            peer.load = load;
            peer.activeTasks = activeTasks;
            peer.lastSeen = Date.now();
            console.log(`📊 [${this.workerId}] Updated peer ${workerId} status: Load ${load}/2, Tasks ${activeTasks}`);
        }
    }

    handleLoadUpdate(data) {
        const { workerId, load, activeTasks } = data;
        if (this.peers.has(workerId)) {
            const peer = this.peers.get(workerId);
            peer.load = load;
            peer.activeTasks = activeTasks;
            peer.lastSeen = Date.now();
        }
    }

    handlePong(data) {
        const { workerId } = data;
        if (this.peers.has(workerId)) {
            const peer = this.peers.get(workerId);
            peer.lastSeen = Date.now();
            console.log(`🏓 [${this.workerId}] Received pong from ${workerId}`);
        }
    }

    startPeerLoadSync() {
        setInterval(() => {
            this.peers.forEach((peer, peerId) => {
                if (peer.ws.readyState === WebSocket.OPEN) {
                    this.requestPeerStatus(peerId);
                }
            });
            this.broadcastLoadUpdate();
        }, 3000);
    }

    broadcastLoadUpdate() {
        const message = {
            type: 'load_update',
            workerId: this.workerId,
            load: this.load,
            activeTasks: this.activeTasks.size,
            lamportTime: this.lamportClock.tick()
        };
        
        this.peers.forEach((peer, peerId) => {
            if (peer.ws.readyState === WebSocket.OPEN) {
                try {
                    peer.ws.send(JSON.stringify(message));
                } catch (error) {
                    console.error(`❌ [${this.workerId}] Failed to send load update to ${peerId}: ${error.message}`);
                }
            }
        });
    }

    startPeerHealthMonitoring() {
        setInterval(() => {
            const now = Date.now();
            const deadPeers = [];
            
            this.peers.forEach((peer, peerId) => {
                if (now - peer.lastSeen > 30000) {
                    deadPeers.push(peerId);
                }
            });
            
            deadPeers.forEach(peerId => {
                console.log(`💀 [${this.workerId}] Peer ${peerId} appears dead, removing connection`);
                const peer = this.peers.get(peerId);
                if (peer.ws) peer.ws.close();
                this.peers.delete(peerId);
            });
            
            if (deadPeers.length > 0) {
                console.log(`🧹 [${this.workerId}] Cleaned up ${deadPeers.length} dead peer connections`);
            }
        }, 10000);
    }

    handleElectionStart(message) {
        const { electionId, readyWorkers } = message;
        this.lamportClock.update(message.lamportTime || 0);
        
        if (!readyWorkers.includes(this.workerId)) {
            console.log(`⚠️  [${this.workerId}] Not in ready workers list for election ${electionId}`);
            return;
        }
        
        this.electionInProgress = false;
        this.currentElectionId = electionId;
        console.log(`🗳️  [${this.workerId}] Starting election ${electionId} with ready workers: [${readyWorkers.join(', ')}]`);
        
        if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
            this.serverWs.send(JSON.stringify({
                type: 'election_status',
                workerId: this.workerId,
                status: 'participating',
                electionId: electionId,
                lamportTime: this.lamportClock.tick()
            }));
        }
        
        const workerNumber = parseInt(this.workerId.replace('worker', ''));
        const delay = 3000 + (workerNumber * 500) + Math.random() * 1000;
        
        setTimeout(() => {
            if (this.peers.size > 0 || readyWorkers.length === 1) {
                this.startElection();
            } else {
                console.log(`⚠️  [${this.workerId}] No peer connections ready, becoming master by default`);
                this.becomeMaster();
            }
        }, delay);
    }

    startElection() {
        if (this.electionInProgress) return;
        
        this.electionInProgress = true;
        console.log(`🗳️  [${this.workerId}] Initiating Chang-Roberts election with ${this.peers.size} connected peers`);
        
        const message = {
            type: 'election',
            candidateId: this.workerId,
            initiatorId: this.workerId,
            electionId: this.currentElectionId,
            lamportTime: this.lamportClock.tick()
        };
        
        if (this.peers.size === 0) {
            console.log(`👑 [${this.workerId}] No peers connected, becoming master immediately`);
            this.becomeMaster();
        } else {
            this.sendToNextInRing(message);
            setTimeout(() => {
                if (this.electionInProgress) {
                    console.log(`⏰ [${this.workerId}] Election timeout - becoming master`);
                    this.becomeMaster();
                }
            }, 20000);
        }
    }

    handleElection(data) {
        const { candidateId, initiatorId, electionId } = data;
        this.lamportClock.update(data.lamportTime || 0);
        
        if (electionId !== this.currentElectionId) {
            console.log(`⚠️  [${this.workerId}] Ignoring election with different ID: ${electionId} (expected: ${this.currentElectionId})`);
            return;
        }
        
        console.log(`🗳️  [${this.workerId}] Received election message: candidate=${candidateId}, initiator=${initiatorId}`);
        
        if (candidateId > this.workerId) {
            console.log(`📤 [${this.workerId}] Forwarding better candidate ${candidateId}`);
            this.sendToNextInRing(data);
        } else if (candidateId === this.workerId && initiatorId === this.workerId) {
            console.log(`🏆 [${this.workerId}] Won election!`);
            this.becomeMaster();
        } else if (candidateId < this.workerId) {
            console.log(`🔄 [${this.workerId}] Replacing candidate ${candidateId} with myself`);
            const newMessage = {
                type: 'election',
                candidateId: this.workerId,
                initiatorId: initiatorId,
                electionId: electionId,
                lamportTime: this.lamportClock.tick()
            };
            this.sendToNextInRing(newMessage);
        }
    }

    sendToNextInRing(message) {
        const currentIndex = this.ring.indexOf(this.workerId);
        if (currentIndex === -1) return;
        
        const nextIndex = (currentIndex + 1) % this.ring.length;
        const nextWorkerId = this.ring[nextIndex];
        
        if (nextWorkerId === this.workerId) {
            this.becomeMaster();
            return;
        }
        
        const peer = this.peers.get(nextWorkerId);
        if (peer && peer.ws.readyState === WebSocket.OPEN) {
            try {
                peer.ws.send(JSON.stringify(message));
                console.log(`📤 [${this.workerId}] Sent ${message.type} to ${nextWorkerId}`);
            } catch (error) {
                console.error(`❌ [${this.workerId}] Failed to send to ${nextWorkerId}: ${error.message}`);
            }
        }
    }

    handleLeaderAnnouncement(data) {
        const { leaderId, electionId } = data;
        this.lamportClock.update(data.lamportTime || 0);
        
        if (electionId === this.currentElectionId) {
            this.electionInProgress = false;
            if (leaderId === this.workerId) {
                this.becomeMaster();
            } else {
                this.isMaster = false;
                this.stopMasterInterface();
                console.log(`👑 [${this.workerId}] Accepting leader: ${leaderId}`);
            }
        }
    }

    handleMasterUpdate(message) {
        const { masterId } = message;
        this.lamportClock.update(message.lamportTime || 0);
        
        if (masterId === this.workerId && !this.isMaster) {
            this.becomeMaster();
        } else if (masterId !== this.workerId && this.isMaster) {
            this.isMaster = false;
            this.stopMasterInterface();
            console.log(`👑 [${this.workerId}] Master updated to: ${masterId}`);
        }
    }

    becomeMaster() {
        if (this.isMaster) return;
        
        this.isMaster = true;
        this.electionInProgress = false;
        this.taskGraph = this.taskGraph || new TaskDAG();
        
        console.log(`👑 [${this.workerId}] BECAME MASTER`);
        console.log(`📊 [${this.workerId}] Connected to ${this.peers.size} peers: [${Array.from(this.peers.keys()).join(', ')}]`);
        
        const announcement = {
            type: 'leader_announcement',
            leaderId: this.workerId,
            electionId: this.currentElectionId,
            lamportTime: this.lamportClock.tick()
        };
        this.broadcastToPeers(announcement);
        
        if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
            this.serverWs.send(JSON.stringify({
                type: 'master_announcement',
                masterId: this.workerId,
                electionId: this.currentElectionId,
                lamportTime: this.lamportClock.tick()
            }));
            
            setTimeout(() => {
                this.serverWs.send(JSON.stringify({
                    type: 'request_recovery',
                    workerId: this.workerId,
                    lamportTime: this.lamportClock.tick()
                }));
            }, 1000);
        }
        
        this.startMasterInterface();
        this.startTaskDistribution();
        
        setTimeout(() => {
            this.peers.forEach((peer, peerId) => {
                this.requestPeerStatus(peerId);
            });
        }, 1000);
    }

    broadcastToPeers(message) {
        this.peers.forEach((peer, peerId) => {
            if (peer.ws.readyState === WebSocket.OPEN) {
                try {
                    peer.ws.send(JSON.stringify(message));
                } catch (error) {
                    console.error(`❌ [${this.workerId}] Failed to broadcast to ${peerId}: ${error.message}`);
                }
            }
        });
    }

    startTaskDistribution() {
        setInterval(() => {
            if (this.isMaster && this.taskGraph && this.taskGraph.getReadyTasks().length > 0) {
                this.distributeNextTask();
            }
        }, 1000);
    }

    startMasterInterface() {
        if (this.rl) return;
        
        this.rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        });
        
        this.rl.on('line', (input) => {
            const parts = input.trim().split(' ');
            const command = parts[0].toLowerCase();
            
            if (command === 'add_task') {
                const dependencies = parts.slice(1);
                this.addMasterTaskWithDependencies(dependencies);
            } else if (command === 'status') {
                this.printMasterStatus();
            } else if (command === 'add_burst') {
                for (let i = 0; i < 5; i++) {
                    setTimeout(() => this.addMasterTaskWithDependencies([]), i * 200);
                }
            } else if (command === 'help') {
                this.printMasterHelp();
            }
        });
        
        console.log(`💼 [MASTER ${this.workerId}] Master interface active. Type 'help' for commands`);
    }

    stopMasterInterface() {
        if (this.rl) {
            this.rl.close();
            this.rl = null;
        }
    }

    printMasterStatus() {
        if (!this.isMaster) {
            console.log(`⚠️  [${this.workerId}] Not a master - cannot show master status`);
            return;
        }
        
        console.log('\n' + '='.repeat(80));
        console.log(`👑 [MASTER ${this.workerId} STATUS]`);
        console.log('='.repeat(80));
        console.log(`🔢 Connected Peers: ${this.peers.size}/${this.ring.length - 1}`);
        console.log(`📋 Active Tasks (Self): ${this.activeTasks.size}`);
        console.log(`⏳ Ready Tasks: ${this.taskGraph ? this.taskGraph.getReadyTasks().length : 0}`);
        console.log(`🔧 Self Load: ${this.load}/2`);
        console.log(`✅ Tasks Completed: ${this.tasksCompleted}`);
        console.log(`🔗 Ring: [${this.ring.join(', ')}]`);
        
        if (this.taskGraph && this.taskGraph.nodes.size > 0) {
            console.log('\n📈 Task Dependencies:');
            this.taskGraph.nodes.forEach((node, taskId) => {
                const deps = this.taskGraph.getTaskDependencies(taskId);
                console.log(`   ${taskId} (${node.task.status}): depends on [${deps.join(', ') || 'none'}]`);
            });
        }
        
        if (this.peers.size > 0) {
            console.log('\n👥 Detailed Peer Status:');
            this.peers.forEach((peer, peerId) => {
                const status = peer.ws.readyState === WebSocket.OPEN ? '🟢 ONLINE' : '🔴 OFFLINE';
                const connected = peer.connected ? '✅' : '❌';
                const lastSeen = Math.floor((Date.now() - peer.lastSeen) / 1000);
                console.log(`   ${peerId}: ${status} ${connected} | Load ${peer.load}/2 | Tasks ${peer.activeTasks || 0} | Last seen: ${lastSeen}s ago`);
            });
        } else {
            console.log('\n⚠️  No peers connected - all tasks will be assigned to self');
        }
        
        console.log('='.repeat(80) + '\n');
    }

    printMasterHelp() {
        console.log('\n📖 [MASTER] Available Commands:');
        console.log('  add_task [dep1 dep2 ...] - Add a single task with optional dependencies');
        console.log('  add_burst               - Add 5 tasks quickly');
        console.log('  status                  - Show detailed master status');
        console.log('  help                    - Show this help message\n');
    }

    startHeartbeat() {
        setInterval(() => {
            this.reportStatusToRegistry();
        }, 5000);
    }

    reportStatusToRegistry() {
        if (this.serverWs && this.serverWs.readyState === WebSocket.OPEN) {
            this.serverWs.send(JSON.stringify({
                type: 'heartbeat',
                workerId: this.workerId,
                load: this.load,
                isMaster: this.isMaster,
                activeTasks: this.activeTasks.size,
                peerConnections: this.peers.size,
                lamportTime: this.lamportClock.tick()
            }));
        }
    }
}

const worker = new DistributedWorker();
