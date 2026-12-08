import { renderAcademyPage } from "./academy.js";
const project = new URLSearchParams(location.search).get("project");
renderAcademyPage(document.getElementById("app"), {
  onBackToLobby() { location.assign("/aidt"); },
  onPracticeStep(index) {
    const stage = index + 1;
    const route = project ? "/aidt/" + encodeURIComponent(project) : "/aidt";
    const params = project && stage === 7 ? "step=6&summary=1" : "step=" + stage;
    location.assign(route + "?" + params);
  },
});
