import React, { useState, useEffect, useRef } from 'react';
import './App.css';
import WorkerGrid from './components/WorkerGrid';
import StatusPanel from './components/StatusPanel';
import TaskManager from './components/TaskManager';
import SystemMetrics from './components/SystemMetrics';
import ActivityLog from './components/ActivityLog';
import TaskDependencyGraph from './components/TaskDependencyGraph';
import { Wifi, WifiOff, Crown, Users, Activity, Clock } from 'lucide-react';

function App() {
  const [workers, setWorkers] = useState(new Map());
  const [currentMaster, setCurrentMaster] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('disconnected');
  const [logs, setLogs] = useState([]);
  const [metrics, setMetrics] = useState({
    totalWorkers: 0,
    readyWorkers: 0,
    pendingWorkers: 0,
    totalLoad: 0,
    avgLoad: 0,
    totalCapacity: 0,
    availableSlots: 0
  });
  const [taskStats, setTaskStats] = useState({
    completed: 0,
    running: 0,
    queued: 0,
    failed: 0,
    total: 0,
    avgProcessingTime: 0,
    successRate: 0,
    tasksWithDependencies: 0
  });
  const [taskDependencies, setTaskDependencies] = useState([]);
  const [lamportClock, setLamportClock] = useState(0);
  
  const wsRef = useRef(null);
  const maxLogs = 100;

  const addLog = (message, type = 'info') => {
    const timestamp = new Date().toLocaleTimeString();
    const newLog = { 
      id: Date.now() + Math.random(), 
      timestamp, 
      message, 
      type,
      lamportTime: lamportClock
    };
    setLogs(prev => [newLog, ...prev].slice(0, maxLogs));
  };

  const updateLamportClock = (receivedTime) => {
    if (receivedTime && receivedTime > 0) {
      setLamportClock(prevTime => Math.max(prevTime, receivedTime) + 1);
    } else {
      setLamportClock(prev => prev + 1);
    }
  };

  const sendMessageToRegistry = (message) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        const currentTime = lamportClock + 1;
        const messageWithTimestamp = {
          ...message,
          lamportTime: currentTime
        };
        
        wsRef.current.send(JSON.stringify(messageWithTimestamp));
        setLamportClock(currentTime);
        addLog(`Sent ${message.type} request (L-Time: ${currentTime})`, 'info');
      } catch (error) {
        addLog(`Failed to send message: ${error.message}`, 'error');
      }
    } else {
      addLog('Cannot send message - not connected to registry', 'warning');
    }
  };

  const updateSingleWorkerStats = (workerId, stats) => {
    setWorkers(prev => {
      const newWorkers = new Map(prev);
      if (newWorkers.has(workerId)) {
        newWorkers.set(workerId, {
          ...newWorkers.get(workerId),
          ...stats,
          lastSeen: Date.now()
        });
      }
      return newWorkers;
    });
  };

  const updateWorkerList = (workerList) => {
    setWorkers(prev => {
      const newWorkers = new Map();
      
      if (Array.isArray(workerList)) {
        workerList.forEach(worker => {
          newWorkers.set(worker.id, {
            id: worker.id,
            load: worker.load || 0,
            isMaster: worker.isMaster || false,
            status: worker.status || 'active',
            lastSeen: worker.lastSeen || Date.now(),
            peerConnections: worker.peerConnections || 0,
            activeTasks: worker.activeTasks || 0,
            serverReady: worker.serverReady !== false
          });
        });
      }
      
      return newWorkers;
    });
  };

  const connectWebSocket = () => {
    try {
      const ws = new WebSocket('ws://localhost:8080');
      wsRef.current = ws;

      ws.onopen = () => {
        setConnectionStatus('connected');
        addLog('Connected to Worker Registry', 'success');
        
        const connectTime = lamportClock + 1;
        ws.send(JSON.stringify({
          type: 'monitor_register',
          clientType: 'dashboard',
          lamportTime: connectTime
        }));
        setLamportClock(connectTime);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          
          // Update Lamport clock first
          if (data.lamportTime) {
            updateLamportClock(data.lamportTime);
          }
          
          handleRegistryMessage(data);
        } catch (error) {
          console.error('Error parsing message:', error);
          addLog(`Error parsing message: ${error.message}`, 'error');
        }
      };

      ws.onclose = () => {
        setConnectionStatus('disconnected');
        addLog('Disconnected from Worker Registry', 'warning');
        
        setTimeout(() => {
          if (wsRef.current?.readyState === WebSocket.CLOSED) {
            connectWebSocket();
          }
        }, 3000);
      };

      ws.onerror = (error) => {
        setConnectionStatus('error');
        addLog('WebSocket connection error', 'error');
      };

    } catch (error) {
      setConnectionStatus('error');
      addLog(`Connection failed: ${error.message}`, 'error');
    }
  };

  const handleRegistryMessage = (data) => {
    const logicalTime = data.lamportTime ? ` (L-Time: ${data.lamportTime})` : '';
    
    switch (data.type) {
      case 'initial_state':
        if (data.workers) updateWorkerList(data.workers);
        setCurrentMaster(data.currentMaster);
        if (data.taskStats) setTaskStats(data.taskStats);
        if (data.taskDependencies) setTaskDependencies(data.taskDependencies);
        if (data.metrics) setMetrics(data.metrics);
        addLog(`Connected and received initial state${logicalTime}`, 'success');
        break;
        
      case 'worker_list_update':
        if (data.workers) updateWorkerList(data.workers);
        setCurrentMaster(data.currentMaster);
        addLog(`Worker list updated${logicalTime}`, 'info');
        break;
        
      case 'worker_registered':
        addLog(`New worker registered: ${data.workerId} (Total: ${data.totalWorkers})${logicalTime}`, 'info');
        break;
        
      case 'worker_ready':
        addLog(`Worker ${data.workerId} is ready${logicalTime}`, 'success');
        break;
        
      case 'worker_disconnected':
        addLog(`Worker ${data.workerId} disconnected${data.wasMaster ? ' (WAS MASTER)' : ''} (Total: ${data.totalWorkers})${logicalTime}`, 'warning');
        break;
        
      case 'master_update':
        setCurrentMaster(data.masterId);
        addLog(`Master ${data.oldMaster ? 'changed from ' + data.oldMaster + ' to' : 'elected:'} ${data.masterId || 'NONE'}${logicalTime}`, 'success');
        break;
        
      case 'worker_status_update':
        if (data.workers) updateWorkerList(data.workers);
        if (data.taskStats) setTaskStats(data.taskStats);
        if (data.metrics) setMetrics(data.metrics);
        break;
        
      case 'task_created':
        addLog(`Task ${data.taskId} created by ${data.masterId}${data.dependencies?.length ? ` with dependencies: [${data.dependencies.join(', ')}]` : ' (no dependencies)'}${logicalTime}`, 'success');
        if (data.dependencies && data.dependencies.length > 0) {
          setTaskDependencies(prev => {
            const newDeps = [...prev];
            data.dependencies.forEach(depId => {
              newDeps.push({
                source: depId,
                target: data.taskId,
                sourceStatus: 'unknown',
                targetStatus: 'queued',
                createdAt: Date.now()
              });
            });
            return newDeps;
          });
        }
        break;
        
      case 'task_started':
        addLog(`Task ${data.taskId} started by ${data.workerId}${logicalTime}`, 'info');
        setTaskDependencies(prev => 
          prev.map(dep => 
            dep.target === data.taskId 
              ? { ...dep, targetStatus: 'running' }
              : dep.source === data.taskId 
                ? { ...dep, sourceStatus: 'running' }
                : dep
          )
        );
        break;
        
      case 'task_completed':
        addLog(`Task ${data.taskId} completed by ${data.workerId} in ${data.processingTime}ms${logicalTime}`, 'success');
        updateSingleWorkerStats(data.workerId, { load: data.newLoad });
        setTaskDependencies(prev => 
          prev.map(dep => 
            dep.target === data.taskId 
              ? { ...dep, targetStatus: 'completed' }
              : dep.source === data.taskId 
                ? { ...dep, sourceStatus: 'completed' }
                : dep
          )
        );
        break;
        
      case 'election_started':
        addLog(`Election started (ID: ${data.electionId}) with candidates: [${data.candidateWorkers?.join(', ')}]${logicalTime}`, 'info');
        break;
        
      case 'election_status':
        addLog(`Election update from ${data.workerId}: ${data.status}${logicalTime}`, 'info');
        break;
        
      case 'task_creation_requested':
        const depText = data.dependencies?.length ? ` with dependencies: [${data.dependencies.join(', ')}]` : ' (no dependencies)';
        addLog(`${data.taskType} task creation requested for ${data.masterId}${depText}${logicalTime}`, 'info');
        break;
        
      default:
        console.log('Unknown message type:', data.type);
    }
  };

  const triggerElection = () => {
    sendMessageToRegistry({
      type: 'trigger_election'
    });
    addLog('Manual election triggered', 'info');
  };

  const resetMaster = () => {
    sendMessageToRegistry({
      type: 'reset_master'
    });
    addLog('Master state reset', 'warning');
  };

  // Update metrics when workers change
  useEffect(() => {
    const workerArray = Array.from(workers.values());
    const totalLoad = workerArray.reduce((sum, worker) => sum + worker.load, 0);
    
    setMetrics(prev => ({
      ...prev,
      totalWorkers: workerArray.length,
      readyWorkers: workerArray.filter(w => w.status === 'active').length,
      pendingWorkers: workerArray.filter(w => w.status !== 'active').length,
      totalLoad: totalLoad,
      avgLoad: workerArray.length > 0 ? totalLoad / workerArray.length : 0,
      totalCapacity: workerArray.length * 2,
      availableSlots: Math.max(0, (workerArray.length * 2) - totalLoad)
    }));
  }, [workers]);

  useEffect(() => {
    connectWebSocket();
    
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  const getConnectionIcon = () => {
    switch (connectionStatus) {
      case 'connected': return <Wifi className="text-green-500" size={20} />;
      case 'error': return <WifiOff className="text-red-500" size={20} />;
      default: return <WifiOff className="text-yellow-500" size={20} />;
    }
  };

  const getStatusColor = () => {
    switch (connectionStatus) {
      case 'connected': return 'text-green-500';
      case 'error': return 'text-red-500';
      default: return 'text-yellow-500';
    }
  };

  return (
    <div className="app">
      <header className="header">
        <div className="header-content">
          <div className="header-left">
            <Activity className="text-blue-500" size={32} />
            <div>
              <h1>Distributed Worker Dashboard</h1>
              <p className="header-subtitle">DAG Tasks • Lamport Clocks • Fault Tolerance</p>
            </div>
          </div>
          
          <div className="header-right">
            <div className="connection-status">
              {getConnectionIcon()}
              <span className={getStatusColor()}>
                {connectionStatus.charAt(0).toUpperCase() + connectionStatus.slice(1)}
              </span>
            </div>
            
            <div className="lamport-clock">
              <Clock className="text-purple-500" size={16} />
              <span className="text-purple-600">L-Clock: {lamportClock}</span>
            </div>
            
            {currentMaster && (
              <div className="master-indicator">
                <Crown className="text-yellow-500" size={16} />
                <span>Master: {currentMaster}</span>
              </div>
            )}
            
            <div className="worker-count">
              <Users className="text-blue-500" size={16} />
              <span>{metrics.totalWorkers} Workers</span>
            </div>
          </div>
        </div>
      </header>

      <main className="main-content">
        <div className="dashboard-grid">
          <div className="dashboard-section">
            <h2>System Overview</h2>
            <SystemMetrics metrics={metrics} taskStats={taskStats} />
          </div>
          
          <div className="dashboard-section">
            <h2>Worker Network</h2>
            <WorkerGrid workers={workers} currentMaster={currentMaster} />
          </div>
          
          <div className="dashboard-section">
            <h2>System Control</h2>
            <StatusPanel 
              connectionStatus={connectionStatus}
              currentMaster={currentMaster}
              metrics={metrics}
              lamportClock={lamportClock}
              onTriggerElection={triggerElection}
              onResetMaster={resetMaster}
            />
          </div>
          
          <div className="dashboard-section">
            <h2>DAG Task Management</h2>
            <TaskManager 
              currentMaster={currentMaster} 
              workers={workers}
              connectionStatus={connectionStatus}
              taskStats={taskStats}
              onSendMessage={sendMessageToRegistry}
            />
          </div>
          
          <div className="dashboard-section full-width">
            <h2>Task Dependency Graph (DAG)</h2>
            <TaskDependencyGraph 
              dependencies={taskDependencies}
              taskStats={taskStats}
            />
          </div>
          
          <div className="dashboard-section full-width">
            <h2>Activity Log</h2>
            <ActivityLog logs={logs} />
          </div>
        </div>
      </main>
    </div>
  );
}

export default App;
