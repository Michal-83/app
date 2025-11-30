import { useState, useEffect, useRef } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import axios from "axios";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Moon, Star, Mic, Square, Play, Trash2, Volume2 } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const SoundRecorder = () => {
  const [isRecording, setIsRecording] = useState(false);
  const [threshold, setThreshold] = useState([30]);
  const [soundLevel, setSoundLevel] = useState(0);
  const [recordings, setRecordings] = useState([]);
  const [stats, setStats] = useState([]);
  const [currentRecordingDuration, setCurrentRecordingDuration] = useState(0);
  const [playingId, setPlayingId] = useState(null);

  const mediaRecorderRef = useRef(null);
  const audioContextRef = useRef(null);
  const analyserRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordingStartTimeRef = useRef(null);
  const silenceTimeoutRef = useRef(null);
  const durationIntervalRef = useRef(null);
  const currentAudioRef = useRef(null);

  useEffect(() => {
    fetchRecordings();
    fetchStats();
    
    // Cleanup on unmount
    return () => {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.stream) {
        mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
      }
    };
  }, []);

  const fetchRecordings = async () => {
    try {
      const response = await axios.get(`${API}/recordings`);
      setRecordings(response.data);
    } catch (error) {
      console.error("Error fetching recordings:", error);
      toast.error("Nie udało się pobrać nagrań");
    }
  };

  const fetchStats = async () => {
    try {
      const response = await axios.get(`${API}/stats`);
      setStats(response.data);
    } catch (error) {
      console.error("Error fetching stats:", error);
    }
  };

  const startMonitoring = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      
      audioContextRef.current = new (window.AudioContext || window.webkitAudioContext)();
      analyserRef.current = audioContextRef.current.createAnalyser();
      const source = audioContextRef.current.createMediaStreamSource(stream);
      source.connect(analyserRef.current);
      analyserRef.current.fftSize = 256;

      mediaRecorderRef.current = new MediaRecorder(stream);
      
      mediaRecorderRef.current.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorderRef.current.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const duration = (Date.now() - recordingStartTimeRef.current) / 1000;
        await saveRecording(audioBlob, duration);
        audioChunksRef.current = [];
      };

      setIsRecording(true);
      monitorSound();
      toast.success("Monitoring rozpoczęty");
    } catch (error) {
      console.error("Error starting monitoring:", error);
      toast.error("Nie udało się uzyskać dostępu do mikrofonu");
    }
  };

  const monitorSound = () => {
    if (!analyserRef.current || !isRecording) return;

    const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
    analyserRef.current.getByteFrequencyData(dataArray);
    
    const average = dataArray.reduce((a, b) => a + b) / dataArray.length;
    const level = Math.min(100, (average / 255) * 100);
    setSoundLevel(level);

    // Check if sound exceeds threshold
    if (level > threshold[0]) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === "inactive") {
        // Start recording
        audioChunksRef.current = [];
        mediaRecorderRef.current.start();
        recordingStartTimeRef.current = Date.now();
        
        // Start duration counter
        durationIntervalRef.current = setInterval(() => {
          setCurrentRecordingDuration((Date.now() - recordingStartTimeRef.current) / 1000);
        }, 100);
      }
      
      // Reset silence timeout
      if (silenceTimeoutRef.current) {
        clearTimeout(silenceTimeoutRef.current);
      }
      
      // Set timeout to stop recording after 2 seconds of silence
      silenceTimeoutRef.current = setTimeout(() => {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
          mediaRecorderRef.current.stop();
          if (durationIntervalRef.current) {
            clearInterval(durationIntervalRef.current);
            setCurrentRecordingDuration(0);
          }
        }
      }, 2000);
    }

    requestAnimationFrame(monitorSound);
  };

  const stopMonitoring = () => {
    setIsRecording(false);
    
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    
    if (mediaRecorderRef.current && mediaRecorderRef.current.stream) {
      mediaRecorderRef.current.stream.getTracks().forEach(track => track.stop());
    }
    
    if (audioContextRef.current) {
      audioContextRef.current.close();
    }
    
    if (silenceTimeoutRef.current) {
      clearTimeout(silenceTimeoutRef.current);
    }
    
    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      setCurrentRecordingDuration(0);
    }
    
    // Stop currently playing audio if any
    if (currentAudioRef.current) {
      currentAudioRef.current.pause();
      currentAudioRef.current = null;
      setPlayingId(null);
    }
    
    setSoundLevel(0);
    toast.info("Monitoring zatrzymany");
  };

  const saveRecording = async (audioBlob, duration) => {
    try {
      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onloadend = async () => {
        const base64Audio = reader.result.split(',')[1];
        const sessionDate = new Date().toISOString().split('T')[0];
        
        await axios.post(`${API}/recordings`, {
          duration: Math.round(duration * 10) / 10,
          audio_data: base64Audio,
          session_date: sessionDate
        });
        
        toast.success(`Nagranie zapisane (${Math.round(duration)}s)`);
        fetchRecordings();
        fetchStats();
      };
    } catch (error) {
      console.error("Error saving recording:", error);
      toast.error("Błąd podczas zapisywania nagrania");
    }
  };

  const playRecording = async (recordingId) => {
    try {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }
      
      if (playingId === recordingId) {
        setPlayingId(null);
        return;
      }
      
      const response = await axios.get(`${API}/recordings/${recordingId}`);
      const audioData = response.data.audio_data;
      
      // Convert base64 to blob and create object URL
      const byteCharacters = atob(audioData);
      const byteNumbers = new Array(byteCharacters.length);
      for (let i = 0; i < byteCharacters.length; i++) {
        byteNumbers[i] = byteCharacters.charCodeAt(i);
      }
      const byteArray = new Uint8Array(byteNumbers);
      const blob = new Blob([byteArray], { type: 'audio/webm' });
      const audioUrl = URL.createObjectURL(blob);
      
      const audio = new Audio(audioUrl);
      
      audio.onended = () => {
        setPlayingId(null);
        URL.revokeObjectURL(audioUrl);
      };
      
      audio.onerror = () => {
        toast.error("Błąd podczas odtwarzania nagrania");
        setPlayingId(null);
        URL.revokeObjectURL(audioUrl);
      };
      
      await audio.play();
      currentAudioRef.current = audio;
      setPlayingId(recordingId);
    } catch (error) {
      console.error("Error playing recording:", error);
      toast.error("Błąd podczas odtwarzania");
    }
  };

  const deleteRecording = async (recordingId) => {
    try {
      await axios.delete(`${API}/recordings/${recordingId}`);
      toast.success("Nagranie usunięte");
      fetchRecordings();
      fetchStats();
    } catch (error) {
      console.error("Error deleting recording:", error);
      toast.error("Błąd podczas usuwania");
    }
  };

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString('pl-PL', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  return (
    <div className="night-sky">
      {/* Stars */}
      {[...Array(50)].map((_, i) => (
        <div
          key={i}
          className="star"
          style={{
            left: `${Math.random() * 100}%`,
            top: `${Math.random() * 100}%`,
            animationDelay: `${Math.random() * 3}s`,
            animationDuration: `${2 + Math.random() * 3}s`
          }}
        />
      ))}

      <div className="container">
        <div className="header-section">
          <div className="title-container">
            <Moon className="moon-icon" size={48} />
            <h1 className="main-title">Nagrywanie Dźwięków Nocnych</h1>
          </div>
          <p className="subtitle">Automatyczne nagrywanie przy wykryciu dźwięku</p>
        </div>

        <Card className="control-card" data-testid="control-panel">
          <CardHeader>
            <CardTitle className="card-title">Panel Sterowania</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="threshold-control">
              <div className="flex justify-between items-center mb-3">
                <label className="text-sm font-medium">Próg detekcji: {threshold[0]}%</label>
                <Volume2 size={20} className="text-blue-400" />
              </div>
              <Slider
                data-testid="threshold-slider"
                value={threshold}
                onValueChange={setThreshold}
                max={100}
                step={1}
                className="threshold-slider"
                disabled={isRecording}
              />
            </div>

            <div className="sound-meter">
              <div className="sound-level-label">Poziom dźwięku: {Math.round(soundLevel)}%</div>
              <div className="sound-bar-container">
                <div 
                  className="sound-bar"
                  style={{ width: `${soundLevel}%` }}
                />
                <div 
                  className="threshold-indicator"
                  style={{ left: `${threshold[0]}%` }}
                />
              </div>
            </div>

            {currentRecordingDuration > 0 && (
              <div className="recording-indicator" data-testid="recording-indicator">
                <div className="recording-pulse" />
                <span>Nagrywanie: {formatDuration(currentRecordingDuration)}</span>
              </div>
            )}

            <div className="button-group">
              {!isRecording ? (
                <Button
                  data-testid="start-monitoring-btn"
                  onClick={startMonitoring}
                  className="action-button start-btn"
                  size="lg"
                >
                  <Mic className="mr-2" size={20} />
                  Rozpocznij Monitoring
                </Button>
              ) : (
                <Button
                  data-testid="stop-monitoring-btn"
                  onClick={stopMonitoring}
                  className="action-button stop-btn"
                  size="lg"
                >
                  <Square className="mr-2" size={20} />
                  Zatrzymaj Monitoring
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <Tabs defaultValue="recordings" className="tabs-container">
          <TabsList className="tabs-list">
            <TabsTrigger value="recordings" data-testid="recordings-tab">Nagrania</TabsTrigger>
            <TabsTrigger value="stats" data-testid="stats-tab">Statystyki</TabsTrigger>
          </TabsList>

          <TabsContent value="recordings" className="tab-content">
            <Card className="data-card">
              <CardHeader>
                <CardTitle className="card-title">Lista Nagrań ({recordings.length})</CardTitle>
              </CardHeader>
              <CardContent>
                {recordings.length === 0 ? (
                  <p className="empty-state">Brak nagrań. Rozpocznij monitoring, aby tworzyć nagrania.</p>
                ) : (
                  <div className="recordings-list">
                    {recordings.map((rec) => (
                      <div key={rec.id} className="recording-item" data-testid={`recording-${rec.id}`}>
                        <div className="recording-info">
                          <div className="recording-time">{formatTime(rec.timestamp)}</div>
                          <div className="recording-duration">{formatDuration(rec.duration)}</div>
                        </div>
                        <div className="recording-actions">
                          <Button
                            data-testid={`play-btn-${rec.id}`}
                            onClick={() => playRecording(rec.id)}
                            size="sm"
                            variant={playingId === rec.id ? "default" : "outline"}
                            className="action-icon-btn"
                          >
                            <Play size={16} />
                          </Button>
                          <Button
                            data-testid={`delete-btn-${rec.id}`}
                            onClick={() => deleteRecording(rec.id)}
                            size="sm"
                            variant="outline"
                            className="action-icon-btn delete-btn"
                          >
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="stats" className="tab-content">
            <Card className="data-card">
              <CardHeader>
                <CardTitle className="card-title">Statystyki Sesji</CardTitle>
              </CardHeader>
              <CardContent>
                {stats.length === 0 ? (
                  <p className="empty-state">Brak danych statystycznych</p>
                ) : (
                  <div className="stats-list">
                    {stats.map((stat) => (
                      <div key={stat.session_date} className="stat-item" data-testid={`stat-${stat.session_date}`}>
                        <div className="stat-date">
                          <Star className="star-icon" size={16} />
                          {new Date(stat.session_date).toLocaleDateString('pl-PL', {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric'
                          })}
                        </div>
                        <div className="stat-details">
                          <div className="stat-item-detail">
                            <span className="stat-label">Liczba nagrań:</span>
                            <span className="stat-value">{stat.recording_count}</span>
                          </div>
                          <div className="stat-item-detail">
                            <span className="stat-label">Całkowity czas:</span>
                            <span className="stat-value">{formatDuration(stat.total_duration)}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
};

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<SoundRecorder />} />
        </Routes>
      </BrowserRouter>
    </div>
  );
}

export default App;