import React from 'react';
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import { TrendingUp, Users, Zap, Activity, CheckCircle, Clock, PlayCircle, AlertCircle, GitBranch, Network } from 'lucide-react';

const SystemMetrics = ({ metrics, taskStats }) => {
  const loadData = [
    { name: 'Used', value: metrics.totalLoad || 0, color: '#3b82f6' },
    { name: 'Available', value: (metrics.totalCapacity || 0) - (metrics.totalLoad || 0), color: '#e5e7eb' }
  ];

  const taskData = [
    { name: 'Completed', value: taskStats?.completed || 0, color: '#10b981' },
    { name: 'Running', value: taskStats?.running || 0, color: '#3b82f6' },
    { name: 'Queued', value: taskStats?.queued || 0, color: '#f59e0b' },
    { name: 'Failed', value: taskStats?.failed || 0, color: '#ef4444' }
  ];

  const dependencyData = [
    { name: 'Independent', value: (taskStats?.total || 0) - (taskStats?.tasksWithDependencies || 0), color: '#10b981' },
    { name: 'DAG Tasks', value: taskStats?.tasksWithDependencies || 0, color: '#8b5cf6' }
  ];

  const totalTasks = (taskStats?.completed || 0) + (taskStats?.running || 0) + (taskStats?.queued || 0) + (taskStats?.failed || 0);
  const successRate = taskStats?.completed > 0 && totalTasks > 0 
    ? ((taskStats.completed / (taskStats.completed + (taskStats.failed || 0))) * 100) 
    : 0;

  const utilizationPercentage = metrics.totalWorkers > 0 ? ((metrics.avgLoad || 0) * 100 / 2) : 0;
  const dependencyRatio = totalTasks > 0 ? ((taskStats?.tasksWithDependencies || 0) / totalTasks * 100) : 0;

  return (
    <div className="system-metrics">
      <div className="metrics-grid">
        <div className="metric-card">
          <div className="metric-icon">
            <Users className="text-blue-500" size={24} />
          </div>
          <div className="metric-content">
            <h3>{metrics.totalWorkers || 0}</h3>
            <p>Total Workers</p>
            <small className="text-green-600">
              {metrics.readyWorkers || 0} active, {metrics.pendingWorkers || 0} pending
            </small>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-icon">
            <Zap className="text-yellow-500" size={24} />
          </div>
          <div className="metric-content">
            <h3>{metrics.totalLoad || 0}</h3>
            <p>Active Tasks</p>
            <small className="text-blue-600">
              Capacity: {metrics.totalCapacity || 0}
            </small>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-icon">
            <TrendingUp className="text-green-500" size={24} />
          </div>
          <div className="metric-content">
            <h3>{utilizationPercentage.toFixed(1)}%</h3>
            <p>System Utilization</p>
            <small className="text-gray-600">
              {(metrics.avgLoad || 0).toFixed(2)} tasks/worker
            </small>
          </div>
        </div>

        <div className="metric-card">
          <div className="metric-icon">
            <Network className="text-purple-500" size={24} />
          </div>
          <div className="metric-content">
            <h3>{dependencyRatio.toFixed(1)}%</h3>
            <p>DAG Complexity</p>
            <small className="text-purple-600">
              {taskStats?.tasksWithDependencies || 0} dependent tasks
            </small>
          </div>
        </div>
      </div>

      <div className="task-statistics-section">
        <div className="section-header">
          <Activity className="text-blue-500" size={24} />
          <h3>📋 Task Analytics</h3>
        </div>

        <div className="task-status-grid">
          <div className="task-status-card completed">
            <div className="card-header">
              <CheckCircle className="text-green-500" size={28} />
              <div className="card-title">
                <h3>{taskStats?.completed || 0}</h3>
                <p>Completed Tasks</p>
              </div>
            </div>
            <div className="card-details">
              <div className="detail-item">
                <span>Success Rate:</span>
                <span className="text-green-600">{successRate.toFixed(1)}%</span>
              </div>
              <div className="detail-item">
                <span>Avg Processing:</span>
                <span>{taskStats?.avgProcessingTime ? `${taskStats.avgProcessingTime}ms` : 'N/A'}</span>
              </div>
            </div>
          </div>

          <div className="task-status-card running">
            <div className="card-header">
              <PlayCircle className="text-blue-500" size={28} />
              <div className="card-title">
                <h3>{taskStats?.running || 0}</h3>
                <p>Running Tasks</p>
              </div>
            </div>
            <div className="card-details">
              <div className="detail-item">
                <span>Currently Processing:</span>
                <span className="text-blue-600">{taskStats?.running || 0} tasks</span>
              </div>
              <div className="detail-item">
                <span>Est. Completion:</span>
                <span>{taskStats?.running ? `${((taskStats.running * 7500) / 1000).toFixed(1)}s` : 'N/A'}</span>
              </div>
            </div>
          </div>

          <div className="task-status-card queued">
            <div className="card-header">
              <Clock className="text-yellow-500" size={28} />
              <div className="card-title">
                <h3>{taskStats?.queued || 0}</h3>
                <p>Queued Tasks</p>
              </div>
            </div>
            <div className="card-details">
              <div className="detail-item">
                <span>Waiting for Dependencies:</span>
                <span className="text-yellow-600">{taskStats?.queued || 0} tasks</span>
              </div>
              <div className="detail-item">
                <span>Est. Wait Time:</span>
                <span>{taskStats?.queued ? `${((taskStats.queued * 7500) / 1000 / Math.max(1, metrics.totalWorkers || 1)).toFixed(1)}s` : 'N/A'}</span>
              </div>
            </div>
          </div>

          <div className="task-status-card failed">
            <div className="card-header">
              <AlertCircle className="text-red-500" size={28} />
              <div className="card-title">
                <h3>{taskStats?.failed || 0}</h3>
                <p>Failed Tasks</p>
              </div>
            </div>
            <div className="card-details">
              <div className="detail-item">
                <span>Failure Rate:</span>
                <span className="text-red-600">{totalTasks > 0 ? (((taskStats?.failed || 0) / totalTasks) * 100).toFixed(1) : 0}%</span>
              </div>
              <div className="detail-item">
                <span>Blocked Dependents:</span>
                <span>{taskStats?.failed || 0} may be affected</span>
              </div>
            </div>
          </div>
        </div>

        <div className="dag-analytics">
          <div className="dag-header">
            <GitBranch className="text-purple-500" size={20} />
            <h4>DAG Structure Analysis</h4>
          </div>
          
          <div className="dag-stats-grid">
            <div className="dag-stat">
              <div className="stat-label">Total Tasks</div>
              <div className="stat-value">{totalTasks}</div>
              <div className="stat-description">In the system</div>
            </div>
            
            <div className="dag-stat">
              <div className="stat-label">DAG Tasks</div>
              <div className="stat-value">{taskStats?.tasksWithDependencies || 0}</div>
              <div className="stat-description">With dependencies</div>
            </div>
            
            <div className="dag-stat">
              <div className="stat-label">Independent</div>
              <div className="stat-value">{totalTasks - (taskStats?.tasksWithDependencies || 0)}</div>
              <div className="stat-description">No dependencies</div>
            </div>
            
            <div className="dag-stat">
              <div className="stat-label">Complexity</div>
              <div className="stat-value">{dependencyRatio.toFixed(1)}%</div>
              <div className="stat-description">Dependency ratio</div>
            </div>
          </div>

          <div className="task-progress-section">
            <div className="progress-header">
              <span>DAG Execution Progress</span>
              <span>{totalTasks > 0 ? ((taskStats?.completed || 0) / totalTasks * 100).toFixed(1) : 0}% Complete</span>
            </div>
            <div className="progress-bar-container">
              <div 
                className="progress-bar completed"
                style={{ width: `${totalTasks > 0 ? ((taskStats?.completed || 0) / totalTasks * 100) : 0}%` }}
              ></div>
              <div 
                className="progress-bar running"
                style={{ 
                  width: `${totalTasks > 0 ? ((taskStats?.running || 0) / totalTasks * 100) : 0}%`,
                  left: `${totalTasks > 0 ? ((taskStats?.completed || 0) / totalTasks * 100) : 0}%`
                }}
              ></div>
              <div 
                className="progress-bar queued"
                style={{ 
                  width: `${totalTasks > 0 ? ((taskStats?.queued || 0) / totalTasks * 100) : 0}%`,
                  left: `${totalTasks > 0 ? (((taskStats?.completed || 0) + (taskStats?.running || 0)) / totalTasks * 100) : 0}%`
                }}
              ></div>
            </div>
            <div className="progress-legend">
              <div className="legend-item">
                <div className="legend-color completed"></div>
                <span>Completed ({taskStats?.completed || 0})</span>
              </div>
              <div className="legend-item">
                <div className="legend-color running"></div>
                <span>Running ({taskStats?.running || 0})</span>
              </div>
              <div className="legend-item">
                <div className="legend-color queued"></div>
                <span>Queued ({taskStats?.queued || 0})</span>
              </div>
              <div className="legend-item">
                <div className="legend-color failed"></div>
                <span>Failed ({taskStats?.failed || 0})</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="charts-grid">
        <div className="chart-container">
          <h4>Task Status Distribution</h4>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie
                data={taskData}
                cx="50%"
                cy="50%"
                innerRadius={35}
                outerRadius={65}
                dataKey="value"
              >
                {taskData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip formatter={(value, name) => [value, name]} />
            </PieChart>
          </ResponsiveContainer>
          <div className="chart-legend">
            {taskData.map((entry, index) => (
              <div key={index} className="legend-item">
                <div className="legend-color" style={{ backgroundColor: entry.color }}></div>
                <span>{entry.name} ({entry.value})</span>
              </div>
            ))}
          </div>
        </div>

        <div className="chart-container">
          <h4>System Load Distribution</h4>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie
                data={loadData}
                cx="50%"
                cy="50%"
                innerRadius={35}
                outerRadius={65}
                dataKey="value"
              >
                {loadData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
          <div className="chart-legend">
            {loadData.map((entry, index) => (
              <div key={index} className="legend-item">
                <div className="legend-color" style={{ backgroundColor: entry.color }}></div>
                <span>{entry.name} ({entry.value})</span>
              </div>
            ))}
          </div>
        </div>

        <div className="chart-container">
          <h4>DAG vs Independent Tasks</h4>
          <ResponsiveContainer width="100%" height={160}>
            <PieChart>
              <Pie
                data={dependencyData}
                cx="50%"
                cy="50%"
                innerRadius={35}
                outerRadius={65}
                dataKey="value"
              >
                {dependencyData.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.color} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
          <div className="chart-legend">
            {dependencyData.map((entry, index) => (
              <div key={index} className="legend-item">
                <div className="legend-color" style={{ backgroundColor: entry.color }}></div>
                <span>{entry.name} ({entry.value})</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SystemMetrics;
