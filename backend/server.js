const WebSocket = require('ws');
const readline = require('readline');
const fs = require('fs').promises;
const path = require('path');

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

class WorkerRegistry {
    constructor() {
        this.lamportClock = new LamportClock();
        this.wss = new WebSocket.Server({ port: 8080 });
        this.workers = new Map();
        this.dashboards = new Set();
        this.workerCounter = 1;
        this.currentMaster = null;
        this.pendingWorkers = new Set();
        this.systemTasks = new Map();
        this.ongoingTasks = new Map();
        this.stateFile = path.join(__dirname, 'system_state.json');
        
        this.setupReadline();
        this.setupWebSocketServer();
        this.startHealthCheck();
        this.startStatusReporting();
        this.startDashboardUpdates();
        this.startStateBackup();
        this.loadSystemState();
    }

    async loadSystemState() {
        try {
            const data = await fs.readFile(this.stateFile, 'utf8');
            const state = JSON.parse(data);
            
            if (state.systemTasks) {
                state.systemTasks.forEach(task => {
                    this.systemTasks.set(task.id, {
                        ...task,
                        dependencies: task.dependencies || []
                    });
                });
                console.log(`🔄 [REGISTRY] Loaded ${this.systemTasks.size} tasks from previous state`);
            }
            
            if (state.ongoingTasks) {
                state.ongoingTasks.forEach(task => {
                    this.ongoingTasks.set(task.id, {
                        ...task,
                        dependencies: task.dependencies || []
                    });
                });
                console.log(`🔄 [REGISTRY] Loaded ${this.ongoingTasks.size} ongoing tasks from previous state`);
            }
            
        } catch (error) {
            if (error.code !== 'ENOENT') {
                console.error(`❌ [REGISTRY] Error loading system state: ${error.message}`);
            }
        }
    }

    async saveSystemState() {
        try {
            const state = {
                systemTasks: Array.from(this.systemTasks.values()).map(task => ({
                    ...task,
                    dependencies: task.dependencies || []
                })),
                ongoingTasks: Array.from(this.ongoingTasks.values()).map(task => ({
                    ...task,
                    dependencies: task.dependencies || []
                })),
                timestamp: Date.now()
            };
            await fs.writeFile(this.stateFile, JSON.stringify(state, null, 2));
        } catch (error) {
            console.error(`❌ [REGISTRY] Error saving system state: ${error.message}`);
        }
    }

    startStateBackup() {
        setInterval(() => {
            this.saveSystemState();
        }, 5000);
    }

    setupReadline() {
        this.rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
        });

        this.rl.on('line', (input) => {
            const command = input.trim().toLowerCase();
            if (command === 'status') {
                this.printRegistryStatus();
            } else if (command === 'task_status') {
                this.printTaskStatus();
            } else if (command === 'trigger_election') {
                this.triggerMasterElection();
            } else if (command === 'reset_master') {
                this.resetMasterState();
            } else if (command === 'dashboard_status') {
                this.printDashboardStatus();
            } else if (command === 'recover_tasks') {
                this.recoverLostTasks();
            } else if (command === 'dag_status') {
                this.printDagStatus();
            } else if (command === 'help') {
                this.printHelp();
            } else {
                console.log('⚠️  [REGISTRY] Task creation is handled by the MASTER worker.');
            }
        });
    }

    setupWebSocketServer() {
        this.wss.on('connection', (ws) => {
            let workerId = null;
            let clientType = null;
            
            ws.on('message', (message) => {
                try {
                    const data = JSON.parse(message);
                    this.lamportClock.update(data.lamportTime || 0);
                    workerId = data.workerId || workerId;
                    clientType = data.type === 'monitor_register' ? 'dashboard' : 'worker';
                    this.handleMessage(ws, data);
                } catch (error) {
                    console.error(`❌ [REGISTRY] Error parsing message: ${error.message}`);
                }
            });

            ws.on('close', () => {
                if (clientType === 'dashboard') {
                    this.handleDashboardDisconnection(ws);
                } else if (workerId) {
                    this.handleWorkerDisconnection(workerId);
                }
            });

            ws.on('error', (error) => {
                console.error(`❌ [REGISTRY] WebSocket error for ${clientType} ${workerId}: ${error.message}`);
            });
        });
    }

    handleMessage(ws, data) {
        console.log(`📨 [REGISTRY] Received message: ${data.type} from ${data.workerId || 'dashboard'}`);
        
        switch (data.type) {
            case 'register':
                this.registerWorker(ws);
                break;
            case 'monitor_register':
                this.handleDashboardConnection(ws, data);
                break;
            case 'worker_ready':
                this.handleWorkerReady(data);
                break;
            case 'heartbeat':
                this.handleHeartbeat(data);
                break;
            case 'master_announcement':
                this.handleMasterAnnouncement(data);
                break;
            case 'election_status':
                this.handleElectionStatus(data);
                break;
            case 'worker_status_report':
                this.handleWorkerStatusReport(data);
                break;
            case 'task_created':
                this.handleTaskCreated(data);
                break;
            case 'task_started':
                this.handleTaskStarted(data);
                break;
            case 'task_completed':
                this.handleTaskCompleted(data);
                break;
            case 'queue_sync':
                this.handleQueueSync(data);
                break;
            case 'request_recovery':
                this.handleRecoveryRequest(data, ws);
                break;
            case 'trigger_election':
                this.triggerMasterElection();
                break;
            case 'reset_master':
                this.resetMasterState();
                break;
            case 'create_task':
                this.handleDashboardTaskCreation(data, ws);
                break;
            case 'create_task_burst':
                this.handleDashboardTaskBurst(data, ws);
                break;
            case 'create_simple_task':
                this.handleSimpleTaskCreation(data, ws);
                break;
            case 'create_workflow':
                this.handleWorkflowCreation(data, ws);
                break;
            default:
                console.log(`⚠️  [REGISTRY] Unknown message type: ${data.type}`);
        }
    }

    handleSimpleTaskCreation(data, ws) {
        const { masterId, taskConfig, requestedBy } = data;
        
        console.log(`📋 [REGISTRY] Simple task creation request: ${taskConfig?.name || 'unnamed'} for master: ${masterId}`);
        console.log(`📋 [REGISTRY] Dependencies: [${taskConfig?.dependencies?.join(', ') || 'none'}]`);
        
        if (masterId !== this.currentMaster) {
            console.log(`⚠️  [REGISTRY] Invalid master for simple task creation: ${masterId} (current: ${this.currentMaster})`);
            return;
        }
        
        const master = this.workers.get(masterId);
        if (master && master.ws.readyState === WebSocket.OPEN) {
            // Forward to master worker
            master.ws.send(JSON.stringify({
                type: 'dashboard_task_request',
                action: 'create_simple',
                taskConfig: taskConfig,
                requestedBy: requestedBy || 'dashboard',
                lamportTime: this.lamportClock.tick()
            }));
            
            console.log(`✅ [REGISTRY] Forwarded simple task creation to master ${masterId}`);
            
            // Notify dashboards
            this.broadcastToDashboards({
                type: 'task_creation_requested',
                masterId: masterId,
                taskType: 'simple',
                taskName: taskConfig?.name,
                dependencies: taskConfig?.dependencies || [],
                requestedBy: requestedBy,
                lamportTime: this.lamportClock.tick()
            });
        } else {
            console.log(`❌ [REGISTRY] Master ${masterId} not available for simple task creation`);
        }
    }

    handleWorkflowCreation(data, ws) {
        const { masterId, workflowType, workflowConfig, requestedBy } = data;
        
        console.log(`📋 [REGISTRY] Workflow creation request: ${workflowType} (${workflowConfig?.length || 0} tasks) for master: ${masterId}`);
        
        if (masterId !== this.currentMaster) {
            console.log(`⚠️  [REGISTRY] Invalid master for workflow creation: ${masterId} (current: ${this.currentMaster})`);
            return;
        }
        
        const master = this.workers.get(masterId);
        if (master && master.ws.readyState === WebSocket.OPEN) {
            // Forward to master worker
            master.ws.send(JSON.stringify({
                type: 'dashboard_task_request',
                action: 'create_workflow',
                workflowType: workflowType,
                workflowConfig: workflowConfig,
                requestedBy: requestedBy || 'dashboard',
                lamportTime: this.lamportClock.tick()
            }));
            
            console.log(`✅ [REGISTRY] Forwarded workflow creation (${workflowType}) to master ${masterId}`);
            
            // Notify dashboards
            this.broadcastToDashboards({
                type: 'workflow_creation_requested',
                masterId: masterId,
                workflowType: workflowType,
                taskCount: workflowConfig?.length || 0,
                requestedBy: requestedBy,
                lamportTime: this.lamportClock.tick()
            });
        } else {
            console.log(`❌ [REGISTRY] Master ${masterId} not available for workflow creation`);
        }
    }

    handleDashboardTaskCreation(data, ws) {
        const { masterId, dependencies, requestedBy } = data;
        
        console.log(`📋 [REGISTRY] Dashboard task creation request for master: ${masterId}`);
        console.log(`📋 [REGISTRY] Dependencies: [${dependencies?.join(', ') || 'none'}]`);
        
        if (masterId !== this.currentMaster) {
            console.log(`⚠️  [REGISTRY] Invalid master for task creation: ${masterId} (current: ${this.currentMaster})`);
            return;
        }
        
        const master = this.workers.get(masterId);
        if (master && master.ws.readyState === WebSocket.OPEN) {
            master.ws.send(JSON.stringify({
                type: 'dashboard_task_request',
                action: 'create_single',
                dependencies: dependencies || [],
                requestedBy: requestedBy || 'dashboard',
                lamportTime: this.lamportClock.tick()
            }));
            
            console.log(`✅ [REGISTRY] Forwarded single task creation to master ${masterId}`);
            
            this.broadcastToDashboards({
                type: 'task_creation_requested',
                masterId: masterId,
                taskType: 'single',
                dependencies: dependencies || [],
                requestedBy: requestedBy,
                lamportTime: this.lamportClock.tick()
            });
        } else {
            console.log(`❌ [REGISTRY] Master ${masterId} not available for task creation`);
        }
    }

    handleDashboardTaskBurst(data, ws) {
        const { masterId, burstSize, dependencies, requestedBy } = data;
        
        console.log(`📋 [REGISTRY] Dashboard task burst request: ${burstSize} tasks for master: ${masterId}`);
        
        if (masterId !== this.currentMaster) {
            console.log(`⚠️  [REGISTRY] Invalid master for task burst: ${masterId}`);
            return;
        }
        
        const master = this.workers.get(masterId);
        if (master && master.ws.readyState === WebSocket.OPEN) {
            master.ws.send(JSON.stringify({
                type: 'dashboard_task_request',
                action: 'create_burst',
                burstSize: burstSize || 5,
                dependencies: dependencies || [],
                requestedBy: requestedBy || 'dashboard',
                lamportTime: this.lamportClock.tick()
            }));
            
            console.log(`✅ [REGISTRY] Forwarded task burst (${burstSize}) to master ${masterId}`);
            
            this.broadcastToDashboards({
                type: 'task_creation_requested',
                masterId: masterId,
                taskType: 'burst',
                burstSize: burstSize,
                dependencies: dependencies || [],
                requestedBy: requestedBy,
                lamportTime: this.lamportClock.tick()
            });
        } else {
            console.log(`❌ [REGISTRY] Master ${masterId} not available for task burst`);
        }
    }

    handleTaskCreated(data) {
        const { taskId, task, masterId } = data;
        
        const dependencies = task.dependencies || [];
        const invalidDeps = dependencies.filter(depId => 
            !this.systemTasks.has(depId) && !this.ongoingTasks.has(depId)
        );
        
        if (invalidDeps.length > 0) {
            console.log(`⚠️  [REGISTRY] Task ${taskId} has invalid dependencies: [${invalidDeps.join(', ')}] - proceeding anyway`);
        }

        this.systemTasks.set(taskId, {
            ...task,
            status: 'queued',
            createdBy: masterId,
            createdAt: Date.now(),
            dependencies: dependencies
        });
        
        console.log(`📝 [REGISTRY] Task ${taskId} created by ${masterId} with dependencies: [${dependencies.join(', ') || 'none'}]`);
        this.saveSystemState();
        
        this.broadcastToDashboards({
            type: 'task_created',
            taskId: taskId,
            masterId: masterId,
            dependencies: dependencies,
            lamportTime: this.lamportClock.tick()
        });
    }

    handleTaskStarted(data) {
        const { taskId, workerId } = data;
        
        if (this.systemTasks.has(taskId)) {
            const task = this.systemTasks.get(taskId);
            task.status = 'running';
            task.assignedTo = workerId;
            task.startedAt = Date.now();
            
            this.ongoingTasks.set(taskId, task);
            console.log(`🚀 [REGISTRY] Task ${taskId} started by ${workerId}`);
            this.saveSystemState();
            
            this.broadcastToDashboards({
                type: 'task_started',
                taskId: taskId,
                workerId: workerId,
                lamportTime: this.lamportClock.tick()
            });
        }
    }

    handleTaskCompleted(data) {
        const { taskId, workerId, processingTime } = data;
        
        if (this.systemTasks.has(taskId)) {
            const task = this.systemTasks.get(taskId);
            task.status = 'completed';
            task.completedAt = Date.now();
            task.processingTime = processingTime;
            
            this.ongoingTasks.delete(taskId);
            console.log(`✅ [REGISTRY] Task ${taskId} completed by ${workerId} in ${processingTime}ms`);
            this.saveSystemState();
            
            this.broadcastToDashboards({
                type: 'task_completed',
                taskId: taskId,
                workerId: workerId,
                processingTime: processingTime,
                lamportTime: this.lamportClock.tick()
            });
        }
    }

    handleDashboardConnection(ws, data) {
        this.dashboards.add(ws);
        console.log(`📊 [REGISTRY] Dashboard connected. Total dashboards: ${this.dashboards.size}`);
        
        this.sendToDashboard(ws, {
            type: 'initial_state',
            workers: this.getWorkerStatusForDashboard(),
            currentMaster: this.currentMaster,
            metrics: this.getSystemMetrics(),
            taskStats: this.getTaskSummary(),
            taskDependencies: this.getTaskDependencies(),
            lamportTime: this.lamportClock.tick()
        });
    }

    handleDashboardDisconnection(ws) {
        this.dashboards.delete(ws);
        console.log(`📊 [REGISTRY] Dashboard disconnected. Total dashboards: ${this.dashboards.size}`);
    }

    getTaskDependencies() {
        const dependencies = [];
        this.systemTasks.forEach((task, taskId) => {
            if (task.dependencies && task.dependencies.length > 0) {
                task.dependencies.forEach(depId => {
                    dependencies.push({
                        source: depId,
                        target: taskId,
                        sourceStatus: (this.systemTasks.get(depId) || this.ongoingTasks.get(depId))?.status || 'unknown',
                        targetStatus: task.status,
                        createdAt: task.createdAt
                    });
                });
            }
        });
        return dependencies;
    }

    getTaskSummary() {
        const completedTasks = Array.from(this.systemTasks.values()).filter(t => t.status === 'completed');
        const runningTasks = Array.from(this.systemTasks.values()).filter(t => t.status === 'running');
        const queuedTasks = Array.from(this.systemTasks.values()).filter(t => t.status === 'queued');
        const failedTasks = Array.from(this.systemTasks.values()).filter(t => t.status === 'failed');
        const tasksWithDependencies = Array.from(this.systemTasks.values()).filter(t => t.dependencies && t.dependencies.length > 0);
        
        const avgProcessingTime = completedTasks.length > 0 
            ? Math.round(completedTasks.reduce((sum, task) => sum + (task.processingTime || 0), 0) / completedTasks.length)
            : 0;
        
        return {
            completed: completedTasks.length,
            running: runningTasks.length,
            queued: queuedTasks.length,
            failed: failedTasks.length,
            total: this.systemTasks.size,
            avgProcessingTime: avgProcessingTime,
            successRate: completedTasks.length + failedTasks.length > 0 
                ? Math.round((completedTasks.length / (completedTasks.length + failedTasks.length)) * 100)
                : 0,
            tasksWithDependencies: tasksWithDependencies.length
        };
    }

    registerWorker(ws) {
        const workerId = `worker${this.workerCounter++}`;
        this.workers.set(workerId, {
            ws: ws,
            load: 0,
            lastHeartbeat: Date.now(),
            status: 'registering',
            isMaster: false,
            joinedAt: Date.now(),
            serverReady: false,
            activeTasks: 0,
            peerConnections: 0
        });

        this.pendingWorkers.add(workerId);

        ws.send(JSON.stringify({
            type: 'registration_complete',
            workerId: workerId,
            currentMaster: this.currentMaster,
            existingWorkers: Array.from(this.workers.keys()).filter(id => 
                id !== workerId && this.workers.get(id).serverReady
            ),
            lamportTime: this.lamportClock.tick()
        }));

        console.log(`✅ [REGISTRY] Worker ${workerId} registered. Total workers: ${this.workers.size}`);
        
        this.broadcastToDashboards({
            type: 'worker_registered',
            workerId: workerId,
            totalWorkers: this.workers.size,
            lamportTime: this.lamportClock.tick()
        });
    }

    handleWorkerReady(data) {
        const { workerId } = data;
        
        if (this.workers.has(workerId)) {
            this.workers.get(workerId).serverReady = true;
            this.workers.get(workerId).status = 'active';
            this.pendingWorkers.delete(workerId);
            
            console.log(`🟢 [REGISTRY] Worker ${workerId} server ready`);
            
            this.broadcastToDashboards({
                type: 'worker_ready',
                workerId: workerId,
                lamportTime: this.lamportClock.tick()
            });
            
            setTimeout(() => {
                this.broadcastWorkerList();
                
                if (!this.currentMaster && this.getReadyWorkers().length >= 1) {
                    setTimeout(() => this.triggerMasterElection(), 2000);
                }
            }, 1000);
        }
    }

    handleHeartbeat(data) {
        const { workerId, load, isMaster, activeTasks, peerConnections } = data;
        
        if (this.workers.has(workerId)) {
            const worker = this.workers.get(workerId);
            const oldLoad = worker.load;
            const oldMaster = worker.isMaster;
            
            worker.load = load;
            worker.lastHeartbeat = Date.now();
            worker.isMaster = isMaster;
            worker.activeTasks = activeTasks;
            worker.peerConnections = peerConnections || 0;
            worker.status = 'active';
            
            if (oldLoad !== load || oldMaster !== isMaster) {
                this.broadcastWorkerStatusToDashboards();
            }
        }
    }

    handleMasterAnnouncement(data) {
        const { masterId, electionId } = data;
        
        if (this.workers.has(masterId)) {
            this.workers.forEach(worker => worker.isMaster = false);
            
            this.workers.get(masterId).isMaster = true;
            const oldMaster = this.currentMaster;
            this.currentMaster = masterId;
            
            console.log(`👑 [REGISTRY] Master ${oldMaster ? 'changed from ' + oldMaster + ' to' : 'elected:'} ${masterId} (Election: ${electionId})`);
            
            if (oldMaster && oldMaster !== masterId) {
                this.triggerTaskRecovery(masterId);
            }
            
            this.broadcastToDashboards({
                type: 'master_update',
                masterId: masterId,
                oldMaster: oldMaster,
                electionId: electionId,
                lamportTime: this.lamportClock.tick()
            });
            
            this.broadcastMasterUpdate(masterId);
        }
    }

    handleElectionStatus(data) {
        const { workerId, status, electionId } = data;
        console.log(`🗳️  [REGISTRY] Election update from ${workerId}: ${status} (ID: ${electionId})`);
        
        this.broadcastToDashboards({
            type: 'election_status',
            workerId: workerId,
            status: status,
            electionId: electionId,
            lamportTime: this.lamportClock.tick()
        });
    }

    handleWorkerStatusReport(data) {
        const { workerId, load, taskCompleted, processingTime } = data;
        
        if (this.workers.has(workerId)) {
            this.workers.get(workerId).load = load;
            
            if (taskCompleted) {
                this.handleTaskCompleted({
                    taskId: taskCompleted,
                    workerId: workerId,
                    processingTime: processingTime
                });
            }
        }
    }

    handleWorkerDisconnection(workerId) {
        if (this.workers.has(workerId)) {
            const worker = this.workers.get(workerId);
            const wasMaster = worker.isMaster;
            
            this.workers.delete(workerId);
            this.pendingWorkers.delete(workerId);
            
            console.log(`❌ [REGISTRY] Worker ${workerId} disconnected${wasMaster ? ' (WAS MASTER)' : ''}. Total workers: ${this.workers.size}`);
            
            this.broadcastToDashboards({
                type: 'worker_disconnected',
                workerId: workerId,
                wasMaster: wasMaster,
                totalWorkers: this.workers.size,
                lamportTime: this.lamportClock.tick()
            });
            
            if (wasMaster) {
                this.currentMaster = null;
                console.log(`🔄 [REGISTRY] Master disconnected - preserving task state for recovery`);
                
                this.broadcastToDashboards({
                    type: 'master_update',
                    masterId: null,
                    lamportTime: this.lamportClock.tick()
                });
                
                setTimeout(() => {
                    if (!this.currentMaster && this.getReadyWorkers().length > 0) {
                        this.triggerMasterElection();
                    }
                }, 3000);
            }
            
            setTimeout(() => this.broadcastWorkerList(), 1000);
        }
    }

    handleRecoveryRequest(data, ws) {
        const { workerId } = data;
        
        if (workerId === this.currentMaster) {
            const recoveryMessage = {
                type: 'task_recovery',
                systemTasks: Array.from(this.systemTasks.values()),
                ongoingTasks: Array.from(this.ongoingTasks.values()),
                lamportTime: this.lamportClock.tick()
            };
            
            ws.send(JSON.stringify(recoveryMessage));
            console.log(`🔄 [REGISTRY] Sent recovery data to new master ${workerId}`);
        }
    }

    triggerTaskRecovery(newMasterId) {
        console.log(`🔄 [REGISTRY] Triggering task recovery for new master ${newMasterId}`);
        
        const worker = this.workers.get(newMasterId);
        if (worker && worker.ws.readyState === WebSocket.OPEN) {
            const recoveryData = {
                type: 'task_recovery',
                systemTasks: Array.from(this.systemTasks.values()),
                ongoingTasks: Array.from(this.ongoingTasks.values()),
                lamportTime: this.lamportClock.tick()
            };
            
            worker.ws.send(JSON.stringify(recoveryData));
            console.log(`📦 [REGISTRY] Sent recovery package to ${newMasterId}: ${this.systemTasks.size} total tasks`);
        }
    }

    handleQueueSync(data) {
        const { queue, masterId } = data;
        
        if (masterId === this.currentMaster) {
            console.log(`🔄 [REGISTRY] Queue synced from ${masterId}: ${queue.length} tasks`);
            this.saveSystemState();
        }
    }

    getReadyWorkers() {
        return Array.from(this.workers.entries())
            .filter(([id, worker]) => worker.serverReady && worker.status === 'active')
            .map(([id, worker]) => id);
    }

    triggerMasterElection() {
        const readyWorkers = this.getReadyWorkers();
        
        if (readyWorkers.length === 0) {
            console.log(`⚠️  [REGISTRY] No ready workers for election`);
            return;
        }

        const electionId = `election-${this.lamportClock.tick()}`;
        console.log(`🗳️  [REGISTRY] Triggering election among ${readyWorkers.length} ready workers (ID: ${electionId})`);
        
        this.broadcastToDashboards({
            type: 'election_started',
            electionId: electionId,
            candidateWorkers: readyWorkers,
            lamportTime: this.lamportClock.tick()
        });
        
        const message = {
            type: 'start_election',
            electionId: electionId,
            readyWorkers: readyWorkers,
            lamportTime: this.lamportClock.tick()
        };
        
        this.broadcastToReady(message);
    }

    resetMasterState() {
        console.log(`🔄 [REGISTRY] Manually resetting master state`);
        const oldMaster = this.currentMaster;
        this.currentMaster = null;
        this.workers.forEach(worker => worker.isMaster = false);
        
        this.broadcastToDashboards({
            type: 'master_reset',
            oldMaster: oldMaster,
            lamportTime: this.lamportClock.tick()
        });
        
        this.broadcastMasterUpdate(null);
        setTimeout(() => this.triggerMasterElection(), 1000);
    }

    broadcastWorkerList() {
        const readyWorkers = this.getReadyWorkers().sort();
        const message = {
            type: 'worker_list_update',
            workers: readyWorkers,
            currentMaster: this.currentMaster,
            lamportTime: this.lamportClock.tick()
        };

        console.log(`📡 [REGISTRY] Broadcasting worker list: [${readyWorkers.join(', ')}] to ${this.workers.size} workers`);
        this.broadcast(message);
        
        this.broadcastToDashboards(message);
    }

    broadcastMasterUpdate(masterId) {
        const message = {
            type: 'master_update',
            masterId: masterId,
            lamportTime: this.lamportClock.tick()
        };
        
        this.broadcast(message);
        this.broadcastToDashboards(message);
    }

    broadcastToReady(message) {
        let sentCount = 0;
        this.workers.forEach((worker, workerId) => {
            if (worker.serverReady && worker.ws.readyState === WebSocket.OPEN) {
                try {
                    worker.ws.send(JSON.stringify(message));
                    sentCount++;
                } catch (error) {
                    console.error(`❌ [REGISTRY] Failed to send to ${workerId}: ${error.message}`);
                }
            }
        });
        
        console.log(`📡 [REGISTRY] Sent to ${sentCount} ready workers`);
    }

    broadcast(message) {
        let sentCount = 0;
        this.workers.forEach((worker, workerId) => {
            if (worker.ws.readyState === WebSocket.OPEN) {
                try {
                    worker.ws.send(JSON.stringify(message));
                    sentCount++;
                } catch (error) {
                    console.error(`❌ [REGISTRY] Failed to broadcast to ${workerId}: ${error.message}`);
                }
            }
        });
        
        console.log(`📡 [REGISTRY] Broadcast sent to ${sentCount}/${this.workers.size} workers`);
    }

    sendToDashboard(ws, message) {
        if (ws.readyState === WebSocket.OPEN) {
            try {
                ws.send(JSON.stringify(message));
            } catch (error) {
                console.error(`❌ [REGISTRY] Failed to send to dashboard: ${error.message}`);
                this.dashboards.delete(ws);
            }
        }
    }

    broadcastToDashboards(message) {
        let sentCount = 0;
        this.dashboards.forEach(ws => {
            if (ws.readyState === WebSocket.OPEN) {
                try {
                    ws.send(JSON.stringify(message));
                    sentCount++;
                } catch (error) {
                    console.error(`❌ [REGISTRY] Failed to broadcast to dashboard: ${error.message}`);
                    this.dashboards.delete(ws);
                }
            } else {
                this.dashboards.delete(ws);
            }
        });
    }

    getWorkerStatusForDashboard() {
        return Array.from(this.workers.entries()).map(([id, worker]) => ({
            id: id,
            load: worker.load,
            isMaster: worker.isMaster,
            status: worker.status,
            activeTasks: worker.activeTasks || 0,
            peerConnections: worker.peerConnections || 0,
            lastSeen: worker.lastHeartbeat,
            serverReady: worker.serverReady
        }));
    }

    getSystemMetrics() {
        const workers = Array.from(this.workers.values());
        const readyWorkers = workers.filter(w => w.serverReady && w.status === 'active');
        const totalLoad = workers.reduce((sum, w) => sum + w.load, 0);
        const taskSummary = this.getTaskSummary();
        
        return {
            totalWorkers: workers.length,
            readyWorkers: readyWorkers.length,
            pendingWorkers: this.pendingWorkers.size,
            totalLoad: totalLoad,
            avgLoad: workers.length > 0 ? totalLoad / workers.length : 0,
            totalCapacity: workers.length * 2,
            availableSlots: Math.max(0, (workers.length * 2) - totalLoad),
            ...taskSummary
        };
    }

    broadcastWorkerStatusToDashboards() {
        this.broadcastToDashboards({
            type: 'worker_status_update',
            workers: this.getWorkerStatusForDashboard(),
            metrics: this.getSystemMetrics(),
            taskStats: this.getTaskSummary(),
            lamportTime: this.lamportClock.tick()
        });
    }

    startDashboardUpdates() {
        setInterval(() => {
            if (this.dashboards.size > 0) {
                this.broadcastToDashboards({
                    type: 'worker_status_update',
                    workers: this.getWorkerStatusForDashboard(),
                    metrics: this.getSystemMetrics(),
                    taskStats: this.getTaskSummary(),
                    lamportTime: this.lamportClock.tick()
                });
            }
        }, 3000);
    }

    startHealthCheck() {
        setInterval(() => {
            const now = Date.now();
            const deadWorkers = [];

            this.workers.forEach((worker, workerId) => {
                if (now - worker.lastHeartbeat > 20000) {
                    deadWorkers.push(workerId);
                }
            });

            deadWorkers.forEach(workerId => {
                console.log(`💀 [REGISTRY] Worker ${workerId} timed out - removing`);
                this.handleWorkerDisconnection(workerId);
            });

            this.dashboards.forEach(ws => {
                if (ws.readyState === WebSocket.CLOSED) {
                    this.dashboards.delete(ws);
                }
            });

        }, 5000);
    }

    startStatusReporting() {
        setInterval(() => {
            this.printRegistryStatus();
        }, 60000);
    }

    printTaskStatus() {
        console.log('\n' + '='.repeat(70));
        console.log('📋 [TASK STATUS]');
        console.log('='.repeat(70));
        
        const summary = this.getTaskSummary();
        console.log(`📊 Total Tasks: ${summary.total}`);
        console.log(`✅ Completed: ${summary.completed}`);
        console.log(`🏃 Running: ${summary.running}`);
        console.log(`⏳ Queued: ${summary.queued}`);
        console.log(`🔗 Tasks with Dependencies: ${summary.tasksWithDependencies}`);
        
        console.log('='.repeat(70) + '\n');
    }

    printRegistryStatus() {
        console.log('\n' + '='.repeat(70));
        console.log('📊 [WORKER REGISTRY STATUS]');
        console.log('='.repeat(70));
        console.log(`🔢 Total Workers: ${this.workers.size} (Ready: ${this.getReadyWorkers().length}, Pending: ${this.pendingWorkers.size})`);
        console.log(`📊 Connected Dashboards: ${this.dashboards.size}`);
        console.log(`👑 Current Master: ${this.currentMaster || 'NONE'}`);
        
        const summary = this.getTaskSummary();
        console.log(`📋 Tasks: ${summary.total} total (${summary.completed} done, ${summary.running} running, ${summary.queued} queued)`);
        
        if (this.workers.size > 0) {
            console.log('\n👥 Worker Details:');
            this.workers.forEach((worker, workerId) => {
                const status = worker.isMaster ? '👑 MASTER' : '👷 WORKER';
                const ready = worker.serverReady ? '🟢' : '🔴';
                const load = `${worker.load}/2`;
                const peers = worker.peerConnections || 0;
                const lastSeen = Math.floor((Date.now() - worker.lastHeartbeat) / 1000);
                console.log(`   ${workerId}: ${ready} ${status} | Load: ${load} | Peers: ${peers} | Last: ${lastSeen}s`);
            });
        }
        
        console.log('='.repeat(70) + '\n');
    }

    printDashboardStatus() {
        console.log('\n' + '='.repeat(50));
        console.log('📊 [DASHBOARD STATUS]');
        console.log('='.repeat(50));
        console.log(`🔢 Connected Dashboards: ${this.dashboards.size}`);
        
        if (this.dashboards.size > 0) {
            console.log('\n📱 Dashboard Connections:');
            this.dashboards.forEach((ws, index) => {
                const status = ws.readyState === WebSocket.OPEN ? '🟢 ONLINE' : '🔴 OFFLINE';
                console.log(`   Dashboard ${index + 1}: ${status}`);
            });
        }
        console.log('='.repeat(50) + '\n');
    }

    printDagStatus() {
        console.log('\n' + '='.repeat(70));
        console.log('🌐 [DAG STATUS]');
        console.log('='.repeat(70));

        const dependencies = this.getTaskDependencies();
        const tasksByStatus = {
            queued: [],
            running: [],
            completed: [],
            failed: []
        };

        this.systemTasks.forEach((task, taskId) => {
            tasksByStatus[task.status]?.push(task);
        });

        Object.entries(tasksByStatus).forEach(([status, tasks]) => {
            if (tasks.length > 0) {
                console.log(`\n📋 ${status.charAt(0).toUpperCase() + status.slice(1)} Tasks (${tasks.length}):`);
                tasks.forEach(task => {
                    const deps = task.dependencies?.join(', ') || 'none';
                    console.log(`   - ${task.id}: [Dependencies: ${deps}]`);
                });
            }
        });

        console.log('\n🔗 Dependency Graph:');
        if (dependencies.length === 0) {
            console.log('   No dependencies defined.');
        } else {
            dependencies.forEach(dep => {
                console.log(`   - ${dep.source} (${dep.sourceStatus}) -> ${dep.target} (${dep.targetStatus})`);
            });
        }

        console.log('='.repeat(70) + '\n');
    }

    recoverLostTasks() {
        console.log(`🔄 [REGISTRY] Manually recovering lost tasks...`);
        
        if (this.currentMaster) {
            this.triggerTaskRecovery(this.currentMaster);
        } else {
            console.log(`⚠️  [REGISTRY] No master available for task recovery`);
        }
    }

    printHelp() {
        console.log('\n📖 [REGISTRY] Available Commands:');
        console.log('  status           - Show current registry status');
        console.log('  task_status      - Show detailed task status');
        console.log('  dag_status       - Show DAG structure and dependencies');
        console.log('  dashboard_status - Show dashboard connections');
        console.log('  trigger_election - Force a new master election');
        console.log('  reset_master     - Reset master state and trigger election');
        console.log('  recover_tasks    - Manually trigger task recovery');
        console.log('  help            - Show this help message\n');
    }
}

const registry = new WorkerRegistry();
console.log('🚀 [REGISTRY] Worker registry running on ws://localhost:8080');
console.log('💾 [REGISTRY] Task state persistence enabled');
console.log('💡 [REGISTRY] Type "help" for available commands');
