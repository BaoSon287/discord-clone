
import { useEffect, useState } from "react";

function App() {
  const [message, setMessage] = useState("Đang kết nối...");

  useEffect(() => {
    fetch("http://localhost:3000/api/health")
      .then((res) => {
        if (!res.ok) throw new Error("API error");
        return res.json();
      })
      .then((data) => setMessage(data.message))
      .catch(() => setMessage("Không thể kết nối Backend"));
  }, []);

  return (
    <div>
      <h1>Discord Clone</h1>
      <p>Backend: {message}</p>
    </div>
  );
}

export default App;
