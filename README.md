# Voice Agent Frontend

React + TypeScript frontend for real-time voice AI agent using LiveKit.

## Features

- Real-time voice communication with AI agent
- LiveKit integration for audio streaming
- Live transcript display
- Modern UI with React and Vite
- TypeScript for type safety

## Tech Stack

- **React 18**: UI framework
- **TypeScript**: Type-safe JavaScript
- **Vite**: Fast build tool and dev server
- **LiveKit Client SDK**: Real-time communication
- **Tailwind CSS** (if applicable): Styling

## Setup

### Prerequisites

- Node.js 16+ and npm
- Backend API running (see backend repository)

### Installation

1. Clone the repository:
```bash
git clone <your-repo-url>
cd voice-agent-frontend
```

2. Install dependencies:
```bash
npm install
```

3. Configure environment variables:
```bash
# Copy example env file
cp .env.example .env.local

# Edit .env.local with your settings
```

### Environment Variables

Create `.env.local` with:

```env
VITE_BACKEND_URL=http://localhost:8000
VITE_LIVEKIT_URL=wss://your-livekit-domain
```

### Development

```bash
# Start dev server
npm run dev
```

App will be available at: `http://localhost:5173`

### Build for Production

```bash
# Type-check and build
npm run build

# Preview production build
npm run preview
```

## Backend Integration

This frontend connects to the Voice Agent Backend API:

### Required Backend Endpoints:
- `GET /token` - Get LiveKit access token
- `POST /session` - Start agent session
- `DELETE /session/{id}` - Stop agent session
- `WS /ws/transcript/{id}` - Live transcript stream

### Backend Repository:
Link to your backend repo here

## Project Structure

```
frontend/
├── src/
│   ├── components/     # React components
│   ├── hooks/          # Custom React hooks
│   ├── utils/          # Utility functions
│   └── App.tsx         # Main app component
├── public/             # Static assets
├── index.html          # HTML entry point
├── vite.config.ts      # Vite configuration
└── package.json        # Dependencies
```

## Usage

1. Ensure backend is running at `VITE_BACKEND_URL`
2. Start the frontend dev server
3. Open browser and grant microphone permissions
4. Click to start voice conversation with AI agent
5. View live transcripts as you speak

## CORS Configuration

Make sure your backend allows requests from your frontend origin:

```env
# In backend .env
CORS_ORIGINS=http://localhost:5173,http://localhost:3000
```

## License

MIT

## Contributing

Pull requests are welcome! For major changes, please open an issue first.
