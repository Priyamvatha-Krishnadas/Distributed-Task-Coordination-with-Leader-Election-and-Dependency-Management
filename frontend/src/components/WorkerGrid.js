import React from 'react';
import { Crown, Cpu, Clock, Users, Zap } from 'lucide-react';

const WorkerGrid = ({ workers, currentMaster }) => {
  const workerArray = Array.from(workers.values());

  const getWorkerStatusColor = (worker) => {
    if (worker.isMaster) return 'worker-master';
    if (worker.load >= 2) return 'worker-busy';
    if (worker.load >= 1) return 'worker-working';
    return 'worker-idle';
  };

  const getLastSeenText = (lastSeen) => {
    const seconds = Math.floor((Date.now() - lastSeen) / 1000);
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m ago`;
  };

  if (workerArray.length === 0) {
    return (
      <div className="no-workers">
        <Users size={48} className="text-gray-400" />
        <p>No workers connected</p>
        <small>Start some workers to see them here</small>
      </div>
    );
  }

  return (
    <div className="worker-grid">
      {workerArray.map(worker => (
        <div key={worker.id} className={`worker-card ${getWorkerStatusColor(worker)}`}>
          <div className="worker-header">
            <div className="worker-id">
              {worker.isMaster && <Crown size={16} className="crown-icon" />}
              <span className="worker-name">{worker.id}</span>
            </div>
            <div className={`status-indicator ${worker.status}`}></div>
          </div>
          
          <div className="worker-metrics">
            <div className="metric">
              <Cpu size={14} />
              <span>Load: {worker.load}/2</span>
            </div>
            
            <div className="metric">
              <Zap size={14} />
              <span>Tasks: {worker.activeTasks || 0}</span>
            </div>
            
            <div className="metric">
              <Users size={14} />
              <span>Peers: {worker.peerConnections || 0}</span>
            </div>
            
            <div className="metric">
              <Clock size={14} />
              <span>{getLastSeenText(worker.lastSeen)}</span>
            </div>
          </div>
          
          <div className="worker-status">
            <span className={`status-badge ${worker.isMaster ? 'master' : worker.status}`}>
              {worker.isMaster ? 'MASTER' : worker.status.toUpperCase()}
            </span>
          </div>
          
          <div className="load-bar">
            <div 
              className="load-fill"
              style={{ width: `${(worker.load / 2) * 100}%` }}
            ></div>
          </div>
        </div>
      ))}
    </div>
  );
};

export default WorkerGrid;
