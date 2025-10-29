import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'
import { Room, createLocalAudioTrack, RoomEvent, RemoteParticipant, RemoteTrack, RemoteTrackPublication, Track } from 'livekit-client'

type TranscriptItem = { role: 'user' | 'agent'; text: string; ts: number }

const backendBase = import.meta.env.VITE_BACKEND_URL || 'http://localhost:8000'
const livekitUrl = import.meta.env.VITE_LIVEKIT_URL || ''

export default function App() {
  const [roomName, setRoomName] = useState('voice-room')
  const [identity, setIdentity] = useState(() => `user-${Math.floor(Math.random()*1e6)}`)
  const [connected, setConnected] = useState(false)
  const [joining, setJoining] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [systemPrompt, setSystemPrompt] = useState<string>('You are a friendly travel assistant.')
  const [transcripts, setTranscripts] = useState<TranscriptItem[]>([])
  const [userSpeaking, setUserSpeaking] = useState(false)
  const [agentSpeaking, setAgentSpeaking] = useState(false)
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedMicId, setSelectedMicId] = useState<string | undefined>(undefined)
  const [userInterim, setUserInterim] = useState<string>('')
  const [agentInterim, setAgentInterim] = useState<string>('')

  const roomRef = useRef<Room | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const audioContainerRef = useRef<HTMLDivElement | null>(null)
  const convoRef = useRef<HTMLDivElement | null>(null)

  const api = useMemo(() => axios.create({ baseURL: backendBase }), [])

  const appendTranscript = useCallback((role: 'user' | 'agent', text: string) => {
    setTranscripts(t => [...t, { role, text, ts: Date.now() }])
  }, [])

  const handleTrackSubscribed = useCallback((track: RemoteTrack, publication: RemoteTrackPublication, _participant: RemoteParticipant) => {
    if (publication.kind === Track.Kind.Audio && audioContainerRef.current) {
      // attach creates an <audio> element that plays the track
      const el = (track as any).attach() as HTMLAudioElement
      el.autoplay = true
      el.muted = false
      audioContainerRef.current.appendChild(el)
    }
  }, [])

  // Fetch microphone devices on mount
  useEffect(() => {
    async function fetchDevices() {
      try {
        await navigator.mediaDevices.getUserMedia({ audio: true }) // prompt for permission
        const devices = await navigator.mediaDevices.enumerateDevices()
        const mics = devices.filter(d => d.kind === 'audioinput')
        setMicDevices(mics)
        if (mics.length > 0 && !selectedMicId) setSelectedMicId(mics[0].deviceId)
      } catch (e) {
        setMicDevices([])
      }
    }
    fetchDevices()
  }, [])

  const start = useCallback(async () => {
    if (!livekitUrl) {
      alert('Set VITE_LIVEKIT_URL in frontend env')
      return
    }
    setJoining(true)
    try {
      console.log('🚀 Step 1: Getting token...', { room: roomName, identity, backend: backendBase })
      // 1) get token
      const tokenRes = await api.get('/token', { params: { room: roomName, identity, name: identity } })
      const token: string = tokenRes.data.token
      console.log('✅ Step 1: Token received')

      console.log('🚀 Step 2: Connecting to LiveKit...', { livekitUrl })
      // 2) connect to room
      const room = new Room({ adaptiveStream: true, dynacast: true })
      room.on(RoomEvent.TrackSubscribed, handleTrackSubscribed)
  await room.connect(livekitUrl, token)
  try { await room.startAudio() } catch {}
      console.log('✅ Step 2: Connected to LiveKit')

      console.log('🚀 Step 3: Publishing microphone...')
      // 3) publish microphone
      const mic = await createLocalAudioTrack(selectedMicId ? { deviceId: { exact: selectedMicId } } : undefined)
      await room.localParticipant.publishTrack(mic, { source: Track.Source.Microphone })
      console.log('✅ Step 3: Microphone published')

      console.log('🚀 Step 4: Starting agent session...', { room: roomName, identity, systemPrompt })
      // 4) call backend to start agent session
      const sessRes = await api.post('/session', { room: roomName, identity, system_prompt: systemPrompt })
      const sid: string = sessRes.data.session_id
      setSessionId(sid)
      console.log('✅ Step 4: Agent session started', { sessionId: sid })

      // 5) open transcript websocket
      const wsUrl = backendBase.replace('http', 'ws') + `/ws/transcript/${sid}`
      const ws = new WebSocket(wsUrl)
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data)
          console.log('📝 Transcript event:', data)
          if (data?.role && data?.text) {
            if (data.role === 'user' && !data.final) {
              setUserInterim(data.text)
            } else if (data.role === 'agent' && !data.final) {
              setAgentInterim(data.text)
            } else {
              appendTranscript(data.role, data.text)
              if (data.role === 'user') setUserInterim('')
              if (data.role === 'agent') setAgentInterim('')
            }
          } else if (data?.role && data?.event) {
            // Handle speech events for visual feedback
            console.log(`🎤 ${data.role} ${data.event}`)
            if (data.role === 'user') {
              setUserSpeaking(data.event === 'speech_started')
              if (data.event === 'speech_ended') setUserInterim('')
            } else if (data.role === 'agent') {
              setAgentSpeaking(data.event === 'speech_started')
              if (data.event === 'speech_ended') setAgentInterim('')
            }
          }
        } catch {
          // ignore non-JSON pongs, etc.
        }
      }
      ws.onopen = () => ws.send('ping')
      wsRef.current = ws

      roomRef.current = room
      setConnected(true)
    } catch (e: any) {
      console.error('❌ Error in start process:', e)
      console.error('❌ Error details:', { 
        message: e?.message, 
        response: e?.response?.data, 
        status: e?.response?.status,
        url: e?.config?.url 
      })
      alert(`Failed to start: ${e?.message || 'Unknown error'}. Check console for details.`)
    } finally {
      setJoining(false)
    }
  }, [api, roomName, identity, systemPrompt, handleTrackSubscribed, selectedMicId])

  const stop = useCallback(async () => {
    try {
      if (sessionId) {
        await api.delete(`/session/${sessionId}`)
      }
    } catch {}
    try {
      wsRef.current?.close()
    } catch {}
    try {
      await roomRef.current?.disconnect()
    } catch {}
    // detach any created audio elements
    if (audioContainerRef.current) {
      try { audioContainerRef.current.querySelectorAll('audio').forEach(a => a.remove()) } catch {}
    }
    roomRef.current = null
    wsRef.current = null
    setSessionId(null)
    setConnected(false)
    setUserSpeaking(false)
    setAgentSpeaking(false)
  }, [api, sessionId])

  // Auto-scroll transcript box to bottom when new content arrives
  useEffect(() => {
    const el = convoRef.current
    if (!el) return
    // Scroll to bottom unconditionally when new messages or interim text appear
    el.scrollTop = el.scrollHeight
  }, [transcripts.length, userInterim, agentInterim])

  useEffect(() => {
    return () => {
      // cleanup on unmount
      try { wsRef.current?.close() } catch {}
      try { roomRef.current?.disconnect() } catch {}
    }
  }, [])

  return (
    <div style={{ minHeight: '100vh', background: 'linear-gradient(120deg, #f3f4f6 0%, #e0e7ff 100%)', fontFamily: 'Inter, Arial, sans-serif' }}>
      {/* Top Navigation Bar */}
      <nav style={{ width: '100%', background: '#312e81', color: 'white', padding: '18px 0', boxShadow: '0 2px 8px #0001', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ fontWeight: 800, fontSize: 26, letterSpacing: -1, color: '#a5b4fc' }}>Voice Agent</span>
      </nav>
      {/* Main Content Area */}
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-start', gap: 40, maxWidth: 1200, margin: '40px auto', padding: '0 24px' }}>
        {/* Controls Column */}
        <section style={{ width: 340, background: '#fff', borderRadius: 18, boxShadow: '0 4px 24px #0001', padding: 32, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div>
            <label style={{ fontWeight: 600, fontSize: 15, marginBottom: 8, display: 'block' }}>Room Name</label>
            <input value={roomName} onChange={e => setRoomName(e.target.value)} disabled={connected || joining} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #e0e7ff', fontSize: 16, background: '#f3f4f6', color: '#312e81', marginBottom: 16 }} />
            <label style={{ fontWeight: 600, fontSize: 15, marginBottom: 8, display: 'block' }}>Identity</label>
            <input value={identity} onChange={e => setIdentity(e.target.value)} disabled={connected || joining} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #e0e7ff', fontSize: 16, background: '#f3f4f6', color: '#312e81', marginBottom: 16 }} />
            <label style={{ fontWeight: 600, fontSize: 15, marginBottom: 8, display: 'block' }}>Microphone</label>
            <select value={selectedMicId} onChange={e => setSelectedMicId(e.target.value)} disabled={connected || joining} style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #e0e7ff', fontSize: 16, background: '#f3f4f6', color: '#312e81', marginBottom: 16 }}>
              {micDevices.length === 0 && <option value="">No microphones found</option>}
              {micDevices.map(d => (
                <option key={d.deviceId} value={d.deviceId}>{d.label || `Microphone (${d.deviceId.slice(0,8)}...)`}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ fontWeight: 600, fontSize: 15, marginBottom: 8, display: 'block' }}>System Prompt</label>
            <textarea value={systemPrompt} onChange={e => setSystemPrompt(e.target.value)} disabled={connected || joining} style={{ width: '100%', height: 60, padding: 10, borderRadius: 8, border: '1px solid #e0e7ff', fontSize: 15, background: '#f3f4f6', color: '#312e81', resize: 'vertical' }} />
          </div>
          <div style={{ textAlign: 'center' }}>
            {!connected ? (
              <button onClick={start} disabled={joining} style={{ width: '100%', padding: '12px 0', fontSize: 18, borderRadius: 8, background: '#6366f1', color: 'white', border: 'none', fontWeight: 700, boxShadow: joining ? 'none' : '0 2px 8px #6366f188', cursor: joining ? 'not-allowed' : 'pointer', transition: 'all 0.2s' }}>{joining ? 'Connecting…' : 'Start Conversation'}</button>
            ) : (
              <button onClick={stop} style={{ width: '100%', padding: '12px 0', fontSize: 18, borderRadius: 8, background: '#f87171', color: 'white', border: 'none', fontWeight: 700, boxShadow: '0 2px 8px #f8717188', cursor: 'pointer', transition: 'all 0.2s' }}>Stop Conversation</button>
            )}
          </div>
          <div ref={audioContainerRef} style={{ display: 'none' }} />
          <div style={{ fontSize: 13, color: '#6366f1', textAlign: 'center', opacity: 0.7, marginTop: 18 }}>
            Powered by LiveKit, OpenAI, Silero VAD
          </div>
        </section>
        {/* Chat/Transcript Column */}
        <section style={{ flex: 1, background: '#fff', borderRadius: 18, boxShadow: '0 4px 24px #0001', padding: 32, minHeight: 480, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18 }}>
            <img src="https://avatars.githubusercontent.com/u/684449?s=200&v=4" alt="Agent" style={{ width: 44, height: 44, borderRadius: '50%', boxShadow: '0 2px 8px #0001' }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 18, color: '#312e81' }}>AI Travel Assistant</div>
              <div style={{ fontSize: 13, color: '#6366f1', opacity: 0.8 }}>Ready to help you plan your next trip!</div>
            </div>
          </div>
          <h3 style={{ fontWeight: 700, fontSize: 17, marginBottom: 8, color: '#312e81' }}>Conversation</h3>
          <div ref={convoRef} style={{ height: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, border: '1px solid #eef2ff', borderRadius: 12, padding: 12, background: '#fafaff' }}>
            {transcripts.length === 0 && !userInterim && !agentInterim ? (
              <div style={{ color: '#a5b4fc', fontStyle: 'italic', textAlign: 'center', padding: 40, fontSize: 16 }}>
                No messages yet… Start a conversation to see transcripts here.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {transcripts.map((t, i) => (
                  <div key={i} style={{ alignSelf: t.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '70%', padding: '10px 16px', borderRadius: t.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px', background: t.role === 'user' ? '#6366f1' : '#e0e7ff', color: t.role === 'user' ? 'white' : '#312e81', fontWeight: 500, fontSize: 15, boxShadow: '0 2px 8px #0001', position: 'relative' }}>
                    <div style={{ fontWeight: 700, marginBottom: 2, fontSize: 13, opacity: 0.8 }}>
                      {t.role === 'user' ? 'You' : 'Agent'}
                    </div>
                    {t.text}
                  </div>
                ))}
              </div>
            )}
            {/* Real-time plain text transcription below transcript list */}
            <div style={{ marginTop: 18, minHeight: 22, fontSize: 16, color: '#6366f1', fontWeight: 500, textAlign: 'left', fontStyle: 'normal', letterSpacing: 0.2 }}>
              {userSpeaking && userInterim && (
                <span>USER (speaking): {userInterim}</span>
              )}
              {agentSpeaking && agentInterim && (
                <span style={{ color: '#10b981', marginLeft: userSpeaking && userInterim ? 24 : 0 }}>AGENT (speaking): {agentInterim}</span>
              )}
            </div>
          </div>
          {/* Speaking indicators */}
          {(userSpeaking || agentSpeaking) && (
            <div style={{ display: 'flex', gap: 12, marginTop: 18 }}>
              {userSpeaking && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#6366f1', fontWeight: 600, fontSize: 14, background: '#e0e7ff', padding: '6px 12px', borderRadius: 20, animation: 'pulse 1.5s infinite' }}>
                  <span>🎤</span> You are speaking...
                </div>
              )}
              {agentSpeaking && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#10b981', fontWeight: 600, fontSize: 14, background: '#d1fae5', padding: '6px 12px', borderRadius: 20, animation: 'pulse 1.5s infinite' }}>
                  <span>🔊</span> Agent is speaking...
                </div>
              )}
            </div>
          )}
        </section>
      </div>
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  )
}
