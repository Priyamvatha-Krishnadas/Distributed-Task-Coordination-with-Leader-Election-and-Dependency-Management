import React, { useEffect, useRef, useState } from 'react';
import { GitBranch, Layers, AlertCircle, CheckCircle, Clock, Play, Network, RefreshCw } from 'lucide-react';

const TaskDependencyGraph = ({ dependencies, taskStats }) => {
  const canvasRef = useRef(null);
  const [selectedNode, setSelectedNode] = useState(null);
  const [graphData, setGraphData] = useState({ nodes: [], edges: [] });
  const [viewMode, setViewMode] = useState('all');
  const [autoRefresh, setAutoRefresh] = useState(true);

  useEffect(() => {
    if (dependencies && dependencies.length > 0) {
      processGraphData();
    } else {
      setGraphData({ nodes: [], edges: [] });
    }
  }, [dependencies, viewMode]);

  useEffect(() => {
    if (graphData.nodes.length > 0) {
      drawGraph();
    }
  }, [graphData, selectedNode]);

  useEffect(() => {
    if (autoRefresh) {
      const interval = setInterval(() => {
        if (graphData.nodes.length > 0) {
          drawGraph();
        }
      }, 2000);
      return () => clearInterval(interval);
    }
  }, [autoRefresh, graphData]);

  const processGraphData = () => {
    const nodes = new Map();
    const edges = [];

    const filteredDeps = dependencies.filter(dep => {
      switch (viewMode) {
        case 'active':
          return dep.sourceStatus === 'running' || dep.targetStatus === 'running' ||
                 dep.sourceStatus === 'queued' || dep.targetStatus === 'queued';
        case 'completed':
          return dep.sourceStatus === 'completed' && dep.targetStatus === 'completed';
        default:
          return true;
      }
    });

    filteredDeps.forEach(dep => {
      if (!nodes.has(dep.source)) {
        nodes.set(dep.source, {
          id: dep.source,
          status: dep.sourceStatus,
          x: 0,
          y: 0,
          connections: 0,
          lastUpdated: Date.now()
        });
      }
      if (!nodes.has(dep.target)) {
        nodes.set(dep.target, {
          id: dep.target,
          status: dep.targetStatus,
          x: 0,
          y: 0,
          connections: 0,
          lastUpdated: Date.now()
        });
      }

      edges.push({
        source: dep.source,
        target: dep.target,
        sourceStatus: dep.sourceStatus,
        targetStatus: dep.targetStatus,
        createdAt: dep.createdAt
      });

      nodes.get(dep.source).connections++;
      nodes.get(dep.target).connections++;
    });

    const nodeArray = Array.from(nodes.values());
    positionNodes(nodeArray, edges);

    setGraphData({
      nodes: nodeArray,
      edges: edges
    });
  };

  const positionNodes = (nodes, edges) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const width = canvas.width;
    const height = canvas.height;
    const centerX = width / 2;
    const centerY = height / 2;

    if (nodes.length === 0) return;

    if (nodes.length === 1) {
      nodes[0].x = centerX;
      nodes[0].y = centerY;
      return;
    }

    if (nodes.length <= 12) {
      const radius = Math.min(width, height) * 0.3;
      nodes.forEach((node, index) => {
        const angle = (index / nodes.length) * 2 * Math.PI;
        node.x = centerX + radius * Math.cos(angle);
        node.y = centerY + radius * Math.sin(angle);
      });
    } else {
      const cols = Math.ceil(Math.sqrt(nodes.length));
      const rows = Math.ceil(nodes.length / cols);
      const cellWidth = width / (cols + 1);
      const cellHeight = height / (rows + 1);

      nodes.forEach((node, index) => {
        const row = Math.floor(index / cols);
        const col = index % cols;
        node.x = cellWidth * (col + 1);
        node.y = cellHeight * (row + 1);
      });
    }
  };

  const drawGraph = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    const { width, height } = canvas;

    ctx.clearRect(0, 0, width, height);
    drawBackground(ctx, width, height);

    graphData.edges.forEach(edge => {
      const sourceNode = graphData.nodes.find(n => n.id === edge.source);
      const targetNode = graphData.nodes.find(n => n.id === edge.target);

      if (sourceNode && targetNode) {
        drawEdge(ctx, sourceNode, targetNode, edge);
      }
    });

    graphData.nodes.forEach(node => {
      drawNode(ctx, node, node.id === selectedNode?.id);
    });

    drawLegend(ctx, width, height);
  };

  const drawBackground = (ctx, width, height) => {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#f8fafc');
    gradient.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    const gridSize = 50;
    
    for (let x = 0; x <= width; x += gridSize) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    
    for (let y = 0; y <= height; y += gridSize) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  };

  const drawEdge = (ctx, source, target, edge) => {
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const angle = Math.atan2(dy, dx);
    
    const midX = (source.x + target.x) / 2;
    const midY = (source.y + target.y) / 2;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const curve = Math.min(distance * 0.2, 50);
    
    const controlX = midX + Math.cos(angle + Math.PI / 2) * curve;
    const controlY = midY + Math.sin(angle + Math.PI / 2) * curve;

    ctx.beginPath();
    ctx.moveTo(source.x, source.y);
    ctx.quadraticCurveTo(controlX, controlY, target.x, target.y);
    
    const sourceCompleted = edge.sourceStatus === 'completed';
    const targetStatus = edge.targetStatus;
    
    if (sourceCompleted && targetStatus === 'running') {
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 3;
    } else if (sourceCompleted && targetStatus === 'completed') {
      ctx.strokeStyle = '#10b981';
      ctx.lineWidth = 2;
    } else if (edge.sourceStatus === 'failed') {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
    } else {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
    }
    
    ctx.stroke();
    ctx.setLineDash([]);

    drawArrowhead(ctx, source, target, controlX, controlY);
  };

  const drawArrowhead = (ctx, source, target, controlX, controlY) => {
    const arrowLength = 12;
    const arrowAngle = Math.PI / 6;
    
    const dx = target.x - controlX;
    const dy = target.y - controlY;
    const angle = Math.atan2(dy, dx);
    
    const endX = target.x - 25 * Math.cos(angle);
    const endY = target.y - 25 * Math.sin(angle);

    ctx.beginPath();
    ctx.moveTo(endX, endY);
    ctx.lineTo(
      endX - arrowLength * Math.cos(angle - arrowAngle),
      endY - arrowLength * Math.sin(angle - arrowAngle)
    );
    ctx.moveTo(endX, endY);
    ctx.lineTo(
      endX - arrowLength * Math.cos(angle + arrowAngle),
      endY - arrowLength * Math.sin(angle + arrowAngle)
    );
    ctx.stroke();
  };

  const drawNode = (ctx, node, isSelected) => {
    const radius = isSelected ? 28 : 22;
    
    if (node.status === 'running') {
      const time = Date.now() / 1000;
      const pulse = Math.sin(time * 3) * 0.5 + 0.5;
      
      ctx.beginPath();
      ctx.arc(node.x, node.y, radius + pulse * 5, 0, 2 * Math.PI);
      ctx.fillStyle = 'rgba(59, 130, 246, 0.3)';
      ctx.fill();
    }
    
    ctx.beginPath();
    ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI);
    
    switch (node.status) {
      case 'completed':
        const completedGradient = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, radius);
        completedGradient.addColorStop(0, '#34d399');
        completedGradient.addColorStop(1, '#10b981');
        ctx.fillStyle = completedGradient;
        break;
      case 'running':
        const runningGradient = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, radius);
        runningGradient.addColorStop(0, '#60a5fa');
        runningGradient.addColorStop(1, '#3b82f6');
        ctx.fillStyle = runningGradient;
        break;
      case 'queued':
        const queuedGradient = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, radius);
        queuedGradient.addColorStop(0, '#fbbf24');
        queuedGradient.addColorStop(1, '#f59e0b');
        ctx.fillStyle = queuedGradient;
        break;
      case 'failed':
        const failedGradient = ctx.createRadialGradient(node.x, node.y, 0, node.x, node.y, radius);
        failedGradient.addColorStop(0, '#f87171');
        failedGradient.addColorStop(1, '#ef4444');
        ctx.fillStyle = failedGradient;
        break;
      default:
        ctx.fillStyle = '#9ca3af';
    }
    
    ctx.fill();
    
    ctx.strokeStyle = isSelected ? '#1f2937' : '#ffffff';
    ctx.lineWidth = isSelected ? 4 : 3;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = isSelected ? 'bold 10px Arial' : '9px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    
    const label = node.id.length > 10 ? node.id.substring(0, 10) + '...' : node.id;
    ctx.fillText(label, node.x, node.y - 2);

    ctx.fillStyle = '#374151';
    ctx.font = '8px Arial';
    ctx.fillText(`(${node.connections})`, node.x, node.y + radius + 15);

    drawStatusIcon(ctx, node.x + radius - 8, node.y - radius + 8, node.status);
  };

  const drawStatusIcon = (ctx, x, y, status) => {
    ctx.fillStyle = '#ffffff';
    ctx.font = '12px Arial';
    ctx.textAlign = 'center';
    
    switch (status) {
      case 'completed': ctx.fillText('✓', x, y); break;
      case 'running': ctx.fillText('▶', x, y); break;
      case 'queued': ctx.fillText('⏳', x, y); break;
      case 'failed': ctx.fillText('✗', x, y); break;
    }
  };

  const drawLegend = (ctx, width, height) => {
    const legendX = width - 200;
    const legendY = 20;
    const legendItems = [
      { color: '#10b981', label: 'Completed', icon: '✓' },
      { color: '#3b82f6', label: 'Running', icon: '▶' },
      { color: '#f59e0b', label: 'Queued', icon: '⏳' },
      { color: '#ef4444', label: 'Failed', icon: '✗' }
    ];

    ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.fillRect(legendX - 15, legendY - 15, 190, legendItems.length * 25 + 40);
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 2;
    ctx.strokeRect(legendX - 15, legendY - 15, 190, legendItems.length * 25 + 40);

    ctx.fillStyle = '#374151';
    ctx.font = 'bold 14px Arial';
    ctx.textAlign = 'left';
    ctx.fillText('Task Status', legendX, legendY + 5);

    legendItems.forEach((item, index) => {
      const y = legendY + 30 + index * 25;
      
      ctx.beginPath();
      ctx.arc(legendX + 10, y, 8, 0, 2 * Math.PI);
      ctx.fillStyle = item.color;
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '10px Arial';
      ctx.textAlign = 'center';
      ctx.fillText(item.icon, legendX + 10, y + 2);

      ctx.fillStyle = '#374151';
      ctx.font = '12px Arial';
      ctx.textAlign = 'left';
      ctx.fillText(item.label, legendX + 25, y + 4);
    });
  };

  const handleCanvasClick = (event) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;

    const clickedNode = graphData.nodes.find(node => {
      const distance = Math.sqrt((x - node.x) ** 2 + (y - node.y) ** 2);
      return distance <= 22;
    });

    setSelectedNode(clickedNode);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
    }
  }, []);

  const getStatusIcon = (status) => {
    switch (status) {
      case 'completed': return <CheckCircle className="text-green-500" size={16} />;
      case 'running': return <Play className="text-blue-500" size={16} />;
      case 'queued': return <Clock className="text-yellow-500" size={16} />;
      case 'failed': return <AlertCircle className="text-red-500" size={16} />;
      default: return <GitBranch className="text-gray-500" size={16} />;
    }
  };

  if (!dependencies || dependencies.length === 0) {
    return (
      <div className="task-dependency-graph">
        <div className="graph-header">
          <Network className="text-purple-500" size={20} />
          <h4>Task Dependency Graph</h4>
        </div>
        
        <div className="no-dependencies">
          <Layers size={48} className="text-gray-400" />
          <p>No task dependencies defined</p>
          <small>Create tasks with dependencies to see the DAG visualization</small>
        </div>
      </div>
    );
  }

  return (
    <div className="task-dependency-graph">
      <div className="graph-header">
        <div className="header-left">
          <Network className="text-purple-500" size={20} />
          <h4>Task Dependency Graph (DAG)</h4>
        </div>
        
        <div className="header-controls">
          <div className="view-mode-selector">
            <button 
              className={viewMode === 'all' ? 'active' : ''}
              onClick={() => setViewMode('all')}
            >
              All
            </button>
            <button 
              className={viewMode === 'active' ? 'active' : ''}
              onClick={() => setViewMode('active')}
            >
              Active
            </button>
            <button 
              className={viewMode === 'completed' ? 'active' : ''}
              onClick={() => setViewMode('completed')}
            >
              Completed
            </button>
          </div>
          
          <button 
            className={`auto-refresh-btn ${autoRefresh ? 'active' : ''}`}
            onClick={() => setAutoRefresh(!autoRefresh)}
          >
            <RefreshCw size={16} />
            Auto Refresh
          </button>
        </div>
        
        <div className="graph-stats">
          <span>{graphData.nodes.length} nodes</span>
          <span>{graphData.edges.length} edges</span>
        </div>
      </div>

      <div className="graph-container">
        <canvas
          ref={canvasRef}
          className="dependency-canvas"
          onClick={handleCanvasClick}
          width={800}
          height={500}
        />
        
        {selectedNode && (
          <div className="node-details">
            <div className="detail-header">
              {getStatusIcon(selectedNode.status)}
              <h5>{selectedNode.id}</h5>
            </div>
            <div className="detail-content">
              <div className="detail-item">
                <span>Status:</span>
                <span className={`status-${selectedNode.status}`}>
                  {selectedNode.status.charAt(0).toUpperCase() + selectedNode.status.slice(1)}
                </span>
              </div>
              <div className="detail-item">
                <span>Connections:</span>
                <span>{selectedNode.connections}</span>
              </div>
              <div className="detail-item">
                <span>Last Updated:</span>
                <span>{Math.floor((Date.now() - selectedNode.lastUpdated) / 1000)}s ago</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="graph-summary">
        <div className="summary-header">
          <Layers className="text-blue-500" size={16} />
          <span>DAG Analysis</span>
        </div>
        <div className="summary-stats">
          <div className="summary-stat">
            <span className="stat-label">Total Nodes:</span>
            <span className="stat-value">{graphData.nodes.length}</span>
          </div>
          <div className="summary-stat">
            <span className="stat-label">Dependencies:</span>
            <span className="stat-value">{graphData.edges.length}</span>
          </div>
          <div className="summary-stat">
            <span className="stat-label">View Mode:</span>
            <span className="stat-value">{viewMode.charAt(0).toUpperCase() + viewMode.slice(1)}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TaskDependencyGraph;
