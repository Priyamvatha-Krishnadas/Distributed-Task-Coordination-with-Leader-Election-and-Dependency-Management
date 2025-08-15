import React, { useRef, useEffect } from 'react';
import { Clock, Info, AlertTriangle, CheckCircle, X } from 'lucide-react';

const ActivityLog = ({ logs }) => {
  const logContainerRef = useRef(null);

  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = 0;
    }
  }, [logs]);

  const getLogIcon = (type) => {
    switch (type) {
      case 'success': return <CheckCircle size={16} className="text-green-500" />;
      case 'warning': return <AlertTriangle size={16} className="text-yellow-500" />;
      case 'error': return <X size={16} className="text-red-500" />;
      default: return <Info size={16} className="text-blue-500" />;
    }
  };

  return (
    <div className="activity-log">
      <div className="log-header">
        <Clock size={16} />
        <span>Real-time Activity</span>
        <span className="log-count">{logs.length} events</span>
      </div>
      
      <div className="log-container" ref={logContainerRef}>
        {logs.length === 0 ? (
          <div className="no-logs">
            <Info size={24} className="text-gray-400" />
            <p>No activity logged yet</p>
            <small>Events will appear here as they happen</small>
          </div>
        ) : (
          <div className="log-list">
            {logs.map(log => (
              <div key={log.id} className={`log-entry ${log.type}`}>
                <div className="log-icon">
                  {getLogIcon(log.type)}
                </div>
                <div className="log-content">
                  <span className="log-message">{log.message}</span>
                  <div className="log-meta">
                    <span className="log-time">{log.timestamp}</span>
                    {log.lamportTime && (
                      <span className="log-lamport-time">L-{log.lamportTime}</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default ActivityLog;
