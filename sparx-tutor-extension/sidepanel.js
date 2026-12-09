document.addEventListener("DOMContentLoaded", () => {
  const apiKeyInput = document.getElementById("apiKey");
  const explainBtn = document.getElementById("explainBtn");
  const copyBtn = document.getElementById("copyBtn");
  const clearHistoryBtn = document.getElementById("clearHistoryBtn");
  const statusDiv = document.getElementById("status");
  const resultCard = document.getElementById("resultCard");
  const codeLabel = document.getElementById("codeLabel");
  const shortAnswerOutput = document.getElementById("shortAnswerOutput");
  const explanationOutput = document.getElementById("explanationOutput");
  const explanationDetails = document.getElementById("explanationDetails");
  const historyList = document.getElementById("historyList");

  chrome.storage.local.get(["geminiKey", "bookworkHistory"], (data) => {
    if (data.geminiKey) apiKeyInput.value = data.geminiKey;
    if (data.bookworkHistory) renderHistory(data.bookworkHistory);
  });

  copyBtn.addEventListener("click", () => {
    navigator.clipboard.writeText(shortAnswerOutput.textContent);
    copyBtn.textContent = "Copied!";
    setTimeout(() => { copyBtn.textContent = "Copy Short Answer"; }, 1500);
  });

  clearHistoryBtn.addEventListener("click", () => {
    chrome.storage.local.set({ bookworkHistory: [] }, () => {
      historyList.innerHTML = "No questions solved yet.";
    });
  });

  explainBtn.addEventListener("click", async () => {
    const apiKey = apiKeyInput.value.trim();
    if (!apiKey) {
      statusDiv.textContent = "Please paste your Gemini API key first.";
      return;
    }

    chrome.storage.local.set({ geminiKey: apiKey });
    explainBtn.disabled = true;
    statusDiv.textContent = "Reading question...";

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

      let bookworkCode = "Unknown";
      try {
        const injectionResults = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => {
            const match = document.body.innerText.match(/Bookwork code:\s*([A-Z0-9]+)/i);
            return match ? match[1] : null;
          }
        });
        if (injectionResults && injectionResults[0] && injectionResults[0].result) {
          bookworkCode = injectionResults[0].result;
        }
      } catch (e) {
        console.log("Could not read page text directly.");
      }

      const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: "png" });
      const base64Image = dataUrl.split(",")[1];

      statusDiv.textContent = "Working out answer...";

      const prompt = `You are a UK GCSE maths tutor. Look at this Sparx Maths question screenshot.
Return ONLY valid JSON with two keys:
"shortAnswer": The exact concise answer Sparx Maths expects (e.g., "14", "3/4", "2x + 5", "42.5"). Do not include full sentences or units unless the input box requires units inside it.
"explanation": A clear plain-text breakdown with two parts: 1) The Rule / Why this method works, and 2) Step-by-step working to write down for bookwork.`;

      const host = ["generativelanguage", "googleapis", "com"].join(".");
      const path = "/v1beta/models/gemini-3.5-flash-lite:generateContent";
      const endpoint = `https://${host}${path}?key=${encodeURIComponent(apiKey)}`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [
              { text: prompt },
              { inline_data: { mime_type: "image/png", data: base64Image } }
            ]
          }],
          generationConfig: {
            responseMimeType: "application/json"
          }
        })
      });

      const result = await response.json();

      if (result.error) {
        throw new Error(result.error.message);
      }

      const rawText = result.candidates[0].content.parts[0].text;
      const parsed = JSON.parse(rawText);

      resultCard.style.display = "block";
      explanationDetails.open = false;
      codeLabel.textContent = `Bookwork Code: ${bookworkCode}`;
      shortAnswerOutput.textContent = parsed.shortAnswer;
      explanationOutput.textContent = parsed.explanation;
      statusDiv.textContent = "Done! Bookwork saved.";

      saveToHistory(bookworkCode, parsed.shortAnswer, parsed.explanation);

    } catch (err) {
      statusDiv.textContent = `Error: ${err.message}`;
    } finally {
      explainBtn.disabled = false;
    }
  });

  function saveToHistory(code, shortAns, explanation) {
    chrome.storage.local.get(["bookworkHistory"], (data) => {
      const history = data.bookworkHistory || [];
      history.unshift({ code, shortAns, explanation });
      const trimmed = history.slice(0, 25);
      chrome.storage.local.set({ bookworkHistory: trimmed }, () => {
        renderHistory(trimmed);
      });
    });
  }

  function renderHistory(history) {
    if (!history || history.length === 0) {
      historyList.innerHTML = "No questions solved yet.";
      return;
    }
    historyList.innerHTML = "";
    history.forEach((item) => {
      const div = document.createElement("div");
      div.className = "history-item";
      div.innerHTML = `<strong>Code ${item.code}:</strong> ${item.shortAns}`;
      div.title = "Click to view saved answer and steps";
      div.onclick = () => {
        resultCard.style.display = "block";
        codeLabel.textContent = `Bookwork Code: ${item.code}`;
        shortAnswerOutput.textContent = item.shortAns;
        explanationOutput.textContent = item.explanation;
      };
      historyList.appendChild(div);
    });
  }
});
