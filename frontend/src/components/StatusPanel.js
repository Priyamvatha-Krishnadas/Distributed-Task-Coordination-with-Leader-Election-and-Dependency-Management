import React from 'react';
import { RefreshCw, Crown, AlertCircle, CheckCircle, Zap, Clock } from 'lucide-react';

const StatusPanel = ({ 
  connectionStatus, 
  currentMaster, 
  metrics, 
  lamportClock,
  onTriggerElection, 
  onResetMaster 
}) => {
  return (
    <div className="status-panel">
      <div className="status-cards">
        <div className="status-card">
          <div className="status-icon">
            {connectionStatus === 'connected' ? 
              <CheckCircle className="text-green-500" size={24} /> :
              <AlertCircle className="text-red-500" size={24} />
            }
          </div>
          <div className="status-info">
            <h3>Registry Connection</h3>
            <p className={connectionStatus === 'connected' ? 'text-green-600' : 'text-red-600'}>
              {connectionStatus.charAt(0).toUpperCase() + connectionStatus.slice(1)}
            </p>
          </div>
        </div>

        <div className="status-card">
          <div className="status-icon">
            <Crown className="text-yellow-500" size={24} />
          </div>
          <div className="status-info">
            <h3>Current Master</h3>
            <p className={currentMaster ? 'text-green-600' : 'text-gray-500'}>
              {currentMaster || 'No Master'}
            </p>
          </div>
        </div>

        <div className="status-card">
          <div className="status-icon">
            <Clock className="text-purple-500" size={24} />
          </div>
          <div className="status-info">
            <h3>Lamport Clock</h3>
            <p className="text-purple-600 font-mono">
              {lamportClock}
            </p>
          </div>
        </div>

        <div className="status-card">
          <div className="status-icon">
            <Zap className="text-blue-500" size={24} />
          </div>
          <div className="status-info">
            <h3>System Load</h3>
            <p className="text-blue-600">
              {metrics.totalLoad || 0} / {metrics.totalCapacity || 0} 
              <small> ({Math.round((metrics.avgLoad || 0) * 100) / 100} avg)</small>
            </p>
          </div>
        </div>
      </div>

      <div className="control-buttons">
        <button 
          className="control-btn primary"
          onClick={onTriggerElection}
          disabled={connectionStatus !== 'connected'}
        >
          <RefreshCw size={16} />
          Trigger Election
        </button>
        
        <button 
          className="control-btn warning"
          onClick={onResetMaster}
          disabled={connectionStatus !== 'connected'}
        >
          <AlertCircle size={16} />
          Reset Master
        </button>
      </div>

      <div className="system-info">
        <div className="info-row">
          <span>Active Workers:</span>
          <span className="text-green-600">{metrics.readyWorkers || 0}</span>
        </div>
        <div className="info-row">
          <span>Pending Workers:</span>
          <span className="text-yellow-600">{metrics.pendingWorkers || 0}</span>
        </div>
        <div className="info-row">
          <span>Total Capacity:</span>
          <span className="text-blue-600">{metrics.totalCapacity || 0} tasks</span>
        </div>
        <div className="info-row">
          <span>Logical Time:</span>
          <span className="text-purple-600 font-mono">{lamportClock}</span>
        </div>
      </div>
    </div>
  );
};

export default StatusPanel;
