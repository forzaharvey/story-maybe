import { useState, useEffect } from 'react';
import Head from 'next/head';

export default function Home() {
  const [currentSession, setCurrentSession] = useState(null);
  const [textInput, setTextInput] = useState('');
  const [error, setError] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);

  // Initialize user ID
  useEffect(() => {
    let userId = localStorage.getItem('storyCreatorUserId');
    if (!userId) {
      userId = `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      localStorage.setItem('storyCreatorUserId', userId);
    }
  }, []);

  // Load existing sessions
  useEffect(() => {
    const loadData = () => {
      try {
        const savedData = localStorage.getItem('storyCreatorData');
        if (savedData) {
          const data = JSON.parse(savedData);
          if (data.sessions?.length > 0) {
            setCurrentSession(data.sessions[0]);
          }
        }
      } catch (err) {
        console.error('Failed to load data:', err);
      }
    };
    
    loadData();
  }, []);

  const saveData = (sessions) => {
    try {
      localStorage.setItem('storyCreatorData', JSON.stringify({ sessions }));
    } catch (err) {
      console.error('Failed to save data:', err);
    }
  };

  const createNewSession = () => {
    const newSession = {
      id: Date.now().toString(),
      title: `我的故事 ${new Date().toLocaleDateString('zh-CN')}`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      fragments: []
    };
    
    setCurrentSession(newSession);
    saveData([newSession]);
  };

  const addFragment = async (content, inputMethod) => {
    if (!content.trim()) return;
    
    if (!currentSession) {
      createNewSession();
      return;
    }
    
    setIsLoading(true);
    
    try {
      const newFragment = {
        id: Date.now().toString(),
        content: content.trim(),
        inputMethod,
        timestamp: Date.now(),
        order: currentSession.fragments.length
      };
      
      const updatedSession = {
        ...currentSession,
        fragments: [...currentSession.fragments, newFragment],
        updatedAt: Date.now()
      };
      
      setCurrentSession(updatedSession);
      saveData([updatedSession]);
      
      if (inputMethod === 'text') {
        setTextInput('');
      }
    } catch (err) {
      console.error('添加片段失败:', err);
      setError('无法保存故事片段');
    } finally {
      setIsLoading(false);
    }
  };

  // WebSocket client for Fun-ASR
  const initializeSpeechRecognition = () => {
    try {
      const apiKey = process.env.NEXT_PUBLIC_DASHSCOPE_API_KEY || 'sk-a1083876c2fb406292083d7b262eaa80';
      
      // Create WebSocket connection
      const ws = new WebSocket('wss://dashscope.aliyuncs.com/api-ws/v1/inference');
      
      ws.onopen = () => {
        console.log('WebSocket connected to Fun-ASR');
        
        // Send run-task command
        const taskId = 'task_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
        const runTaskMessage = {
          header: {
            action: 'run-task',
            task_id: taskId,
            streaming: 'duplex'
          },
          payload: {
            task_group: 'audio',
            task: 'asr',
            function: 'recognition',
            model: 'fun-asr-realtime',
            parameters: {
              sample_rate: 16000,
              format: 'wav'
            },
            input: {}
          }
        };
        
        ws.send(JSON.stringify(runTaskMessage));
      };
      
      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          
          switch (message.header.event) {
            case 'result-generated':
              if (message.payload.output?.sentence?.text) {
                const result = message.payload.output.sentence.text;
                addFragment(result, 'voice');
              }
              break;
              
            case 'task-failed':
              console.error('Fun-ASR task failed:', message.header.error_message);
              setError(`语音识别失败: ${message.header.error_message}`);
              setIsRecording(false);
              setIsLoading(false);
              break;
          }
        } catch (error) {
          console.error('Error parsing message:', error);
        }
      };
      
      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        setError('语音识别连接失败');
        setIsRecording(false);
        setIsLoading(false);
      };
      
      return ws;
    } catch (error) {
      console.error('Failed to initialize speech recognition:', error);
      setError('语音识别初始化失败');
      return null;
    }
  };

  const startRecording = async () => {
    setIsLoading(true);
    
    try {
      const ws = initializeSpeechRecognition();
      if (!ws) return;
      
      // Get audio stream
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      
      const recorder = new MediaRecorder(stream, { mimeType: 'audio/wav' });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0 && ws.readyState === WebSocket.OPEN) {
          ws.send(event.data);
        }
      };
      
      recorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        // Send finish-task command
        const finishTaskMessage = {
          header: {
            action: 'finish-task',
            task_id: 'task_' + Date.now(),
            streaming: 'duplex'
          },
          payload: { input: {} }
        };
        ws.send(JSON.stringify(finishTaskMessage));
        setIsRecording(false);
        setIsLoading(false);
      };
      
      recorder.start(100);
      setIsRecording(true);
      setIsLoading(false);
      
    } catch (error) {
      console.error('录音启动失败:', error);
      setError('无法启动录音，请检查麦克风权限');
      setIsLoading(false);
    }
  };

  const stopRecording = () => {
    // Recording will stop automatically when MediaRecorder stops
    // The onstop handler will handle cleanup
  };

  const handleTextSubmit = (e) => {
    e.preventDefault();
    if (textInput.trim()) {
      addFragment(textInput, 'text');
    }
  };

  return (
    <>
      <Head>
        <title>小作家的故事天地</title>
        <meta name="description" content="为二年级小女生设计的故事创作助手" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>

      <div className="app">
        <header className="app-header">
          <h1>✨ 小作家的故事天地 ✨</h1>
          <button 
            onClick={createNewSession} 
            className="new-session-btn"
            disabled={isLoading}
          >
            📝 新故事
          </button>
        </header>

        {error && (
          <div className="error-message">
            {error}
            <button onClick={() => setError(null)}>×</button>
          </div>
        )}

        <main className="main-content">
          <div className="input-section">
            <button 
              onClick={isRecording ? stopRecording : startRecording}
              className={`voice-button ${isRecording ? 'listening' : ''}`}
              disabled={isLoading}
            >
              {isRecording ? '🎤 停止录音' : '🎤 开始说话'}
            </button>
            
            {isRecording && <div className="listening-indicator">正在录音...</div>}
            
            <form onSubmit={handleTextSubmit} className="text-input-form">
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="或者在这里输入你的故事..."
                className="text-input"
                disabled={isLoading}
              />
              <button type="submit" className="submit-btn" disabled={isLoading}>
                📤 添加到故事
              </button>
            </form>
          </div>

          {currentSession ? (
            <div className="story-display">
              <h2>{currentSession.title}</h2>
              <div className="fragments-list">
                {currentSession.fragments.map((fragment) => (
                  <div key={fragment.id} className={`fragment ${fragment.inputMethod}`}>
                    <div className="fragment-content">{fragment.content}</div>
                    <div className="fragment-meta">
                      {fragment.inputMethod === 'voice' ? '🎤' : '✍️'} 
                      {new Date(fragment.timestamp).toLocaleTimeString('zh-CN')}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="story-display">
              <h2>点击"新故事"开始创作吧！</h2>
            </div>
          )}
        </main>
      </div>
    </>
  );
}