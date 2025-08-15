# Distributed Worker System

A robust distributed worker system with master election, load balancing, and a beautiful real-time dashboard.

## Architecture

- **Registry Server**: Worker registration and coordination (Port 8080)
- **Workers**: Distributed task processors with peer-to-peer communication (Ports 9001+)
- **Dashboard**: Real-time monitoring and management interface (Port 3000)

## Quick Start

### 1. Start the Registry Server

Terminal 1
```bash
cd backend
npm install
npm run start:server

```
### 2. Start Workers

Terminal 2
```bash
cd backend
npm run start:worker
```
Terminal 3
```bash
cd backend
npm run start:worker
```
Add more workers as needed...


### 3. Start the Dashboard
```bash
cd frontend
npm install
npm start
```

### 4. Access the Dashboard
Open http://localhost:3000 in your browser

## Features

- ✅ Automatic master election (Chang-Roberts algorithm)
- ✅ Dynamic load balancing (Least Loaded First)
- ✅ Fault tolerance and recovery
- ✅ Real-time monitoring dashboard
- ✅ Task management and distribution
- ✅ Peer-to-peer worker communication
- ✅ Beautiful visualizations and metrics
