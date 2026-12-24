import { useEffect, useState } from "react";
import "./App.css";

function App() {
  const [status, setStatus] = useState("Conectando...");

  useEffect(() => {
    fetch("http://127.0.0.1:8000/api/v1/health")
      .then((response) => {
        if (!response.ok) throw new Error("API error");
        return response.json();
      })
      .then((data) => setStatus(data.status))
      .catch(() => setStatus("Sin conexión"));
  }, []);

  return (
    <main>
      <h1>Global Finance</h1>
      <h2>Global Financial Intelligence Platform</h2>

      <p>Estado del backend: {status}</p>
    </main>
  );
}

export default App;