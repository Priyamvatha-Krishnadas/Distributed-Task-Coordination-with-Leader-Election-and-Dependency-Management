import React, { useState } from 'react';
import { Plus, Play, BarChart3, AlertTriangle, Zap, Clock, GitBranch } from 'lucide-react';

const TaskManager = ({ currentMaster, workers, connectionStatus, taskStats, onSendMessage }) => {
  const [taskCount, setTaskCount] = useState(1);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [lastTaskCreated, setLastTaskCreated] = useState(null);
  const [dependencies, setDependencies] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  
  const masterWorker = currentMaster ? workers.get(currentMaster) : null;
  const availableWorkers = Array.from(workers.values()).filter(w => w.load < 2);
  const totalCapacity = Array.from(workers.values()).reduce((sum, w) => sum + (2 - w.load), 0);

  const parseTaskDependencies = () => {
    return dependencies
      .split(',')
      .map(d => d.trim())
      .filter(d => d.length > 0);
  };

  const handleCreateSingleTask = async () => {
    if (!currentMaster || connectionStatus !== 'connected') return;
    
    setIsCreatingTask(true);
    const taskDependencies = parseTaskDependencies();
    
    try {
      onSendMessage({
        type: 'create_task',
        masterId: currentMaster,
        taskType: 'single',
        dependencies: taskDependencies,
        requestedBy: 'dashboard'
      });
      
      setLastTaskCreated(`Single task requested with ${taskDependencies.length} dependencies`);
      
      setTimeout(() => {
        setIsCreatingTask(false);
        setLastTaskCreated(null);
      }, 4000);
      
    } catch (error) {
      console.error('Failed to create task:', error);
      setIsCreatingTask(false);
    }
  };

  const handleCreateTaskBurst = async () => {
    if (!currentMaster || connectionStatus !== 'connected') return;
    
    setIsCreatingTask(true);
    const taskDependencies = parseTaskDependencies();
    
    try {
      onSendMessage({
        type: 'create_task_burst',
        masterId: currentMaster,
        burstSize: 5,
        dependencies: taskDependencies,
        requestedBy: 'dashboard'
      });
      
      setLastTaskCreated(`Task burst (5 tasks) requested with ${taskDependencies.length} dependencies each`);
      
      setTimeout(() => {
        setIsCreatingTask(false);
        setLastTaskCreated(null);
      }, 4000);
      
    } catch (error) {
      console.error('Failed to create task burst:', error);
      setIsCreatingTask(false);
    }
  };

  const handleCreateCustomBurst = async () => {
    if (!currentMaster || connectionStatus !== 'connected' || taskCount < 1) return;
    
    setIsCreatingTask(true);
    const taskDependencies = parseTaskDependencies();
    
    try {
      onSendMessage({
        type: 'create_task_burst',
        masterId: currentMaster,
        burstSize: taskCount,
        dependencies: taskDependencies,
        requestedBy: 'dashboard'
      });
      
      setLastTaskCreated(`Custom burst (${taskCount} tasks) requested with ${taskDependencies.length} dependencies each`);
      
      setTimeout(() => {
        setIsCreatingTask(false);
        setLastTaskCreated(null);
      }, 4000);
      
    } catch (error) {
      console.error('Failed to create custom burst:', error);
      setIsCreatingTask(false);
    }
  };

  const isButtonDisabled = !currentMaster || connectionStatus !== 'connected' || isCreatingTask;

  return (
    <div className="task-manager">
      <div className="task-status">
        <div className="status-header">
          <BarChart3 className="text-blue-500" size={20} />
          <h3>DAG Task Management & Control</h3>
        </div>
        
        {!currentMaster ? (
          <div className="no-master-warning">
            <AlertTriangle className="text-yellow-500" size={24} />
            <p>No master worker available</p>
            <small>Wait for master election to complete</small>
          </div>
        ) : (
          <div className="master-info">
            <div className="master-connection">
              <h4>Master Worker: {currentMaster}</h4>
              <p className="connection-status">
                Status: <span className={connectionStatus === 'connected' ? 'text-green-600' : 'text-red-600'}>
                  {connectionStatus === 'connected' ? '🟢 Connected' : '🔴 Disconnected'}
                </span>
              </p>
            </div>
            
            <div className="capacity-info">
              <div className="capacity-item">
                <span>Available Workers:</span>
                <span className="text-green-600">{availableWorkers.length}</span>
              </div>
              <div className="capacity-item">
                <span>Total Capacity:</span>
                <span className="text-blue-600">{totalCapacity} slots</span>
              </div>
              <div className="capacity-item">
                <span>Master Load:</span>
                <span className={masterWorker?.load >= 2 ? 'text-red-600' : 'text-green-600'}>
                  {masterWorker?.load || 0}/2
                </span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="dag-task-stats">
        <div className="stats-header">
          <GitBranch className="text-purple-500" size={20} />
          <h4>DAG Task Statistics</h4>
        </div>
        
        <div className="stats-grid">
          <div className="stat-card">
            <div>
              <span className="stat-value">{taskStats?.total || 0}</span>
              <span className="stat-label">Total Tasks</span>
            </div>
          </div>
          
          <div className="stat-card">
            <div>
              <span className="stat-value">{taskStats?.tasksWithDependencies || 0}</span>
              <span className="stat-label">DAG Tasks</span>
            </div>
          </div>
          
          <div className="stat-card">
            <div>
              <span className="stat-value">{taskStats?.queued || 0}</span>
              <span className="stat-label">Queued</span>
            </div>
          </div>
          
          <div className="stat-card">
            <div>
              <span className="stat-value">{taskStats?.running || 0}</span>
              <span className="stat-label">Running</span>
            </div>
          </div>
        </div>
      </div>

      <div className="task-creation-controls">
        <div className="section-header">
          <Zap className="text-purple-500" size={20} />
          <h4>Create DAG Tasks</h4>
          <button 
            className="toggle-advanced"
            onClick={() => setShowAdvanced(!showAdvanced)}
          >
            {showAdvanced ? 'Hide' : 'Show'} Dependencies
          </button>
        </div>
        
        {lastTaskCreated && (
          <div className="task-creation-feedback">
            <Clock className="text-blue-500" size={16} />
            <span>{lastTaskCreated}</span>
          </div>
        )}

        {showAdvanced && (
          <div className="dependency-section">
            <div className="dependency-input">
              <label htmlFor="dependencies">Task Dependencies (comma-separated task IDs):</label>
              <input
                id="dependencies"
                type="text"
                value={dependencies}
                onChange={(e) => setDependencies(e.target.value)}
                placeholder="e.g., task-123, task-456"
                disabled={isButtonDisabled}
                className="dependency-input-field"
              />
              <small className="dependency-help">
                Enter existing task IDs that must complete before new tasks can start. Leave empty for independent tasks.
              </small>
            </div>
          </div>
        )}
        
        <div className="task-buttons">
          <button 
            className="task-btn primary"
            onClick={handleCreateSingleTask}
            disabled={isButtonDisabled}
          >
            <Plus size={16} />
            Create Single DAG Task
            {isCreatingTask && <div className="spinner"></div>}
          </button>
          
          <button 
            className="task-btn secondary"
            onClick={handleCreateTaskBurst}
            disabled={isButtonDisabled}
          >
            <Play size={16} />
            Create DAG Burst (5 tasks)
            {isCreatingTask && <div className="spinner"></div>}
          </button>
        </div>

        <div className="custom-burst-control">
          <div className="input-group">
            <label htmlFor="taskCount">Custom DAG Burst Size:</label>
            <input
              id="taskCount"
              type="number"
              min="1"
              max="20"
              value={taskCount}
              onChange={(e) => setTaskCount(Math.max(1, Math.min(20, parseInt(e.target.value) || 1)))}
              disabled={isButtonDisabled}
              className="task-count-input"
            />
            <button 
              className="task-btn accent"
              onClick={handleCreateCustomBurst}
              disabled={isButtonDisabled || taskCount < 1}
            >
              <Zap size={16} />
              Create {taskCount} DAG Tasks
              {isCreatingTask && <div className="spinner"></div>}
            </button>
          </div>
        </div>

        <div className="task-info">
          <h5>⚡ DAG Task Features:</h5>
          <ul>
            <li>Automatic topological sorting ensures correct execution order</li>
            <li>Cycle detection prevents infinite dependency loops</li>
            <li>Tasks with dependencies wait for prerequisite completion</li>
            <li>Each task runs for 5-10 seconds with random duration</li>
            <li>Failed dependency tasks block dependent task execution</li>
            <li>Lamport clocks ensure consistent logical ordering</li>
          </ul>
        </div>
      </div>

      <div className="worker-availability">
        <h4>Worker Availability & Load Balancing</h4>
        <div className="availability-grid">
          {Array.from(workers.values()).map(worker => (
            <div key={worker.id} className={`availability-item ${worker.load >= 2 ? 'busy' : 'available'}`}>
              <div className="worker-header">
                <span className="worker-name">
                  {worker.id}
                  {worker.isMaster && <span className="master-badge">👑</span>}
                </span>
                <span className="load-indicator">{worker.load}/2</span>
              </div>
              <div className="availability-bar">
                <div 
                  className="availability-fill"
                  style={{ width: `${(worker.load / 2) * 100}%` }}
                ></div>
              </div>
              <div className="worker-stats">
                <small>Active: {worker.activeTasks || 0} | Peers: {worker.peerConnections || 0}</small>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default TaskManager;
