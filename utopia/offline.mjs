if ("serviceWorker" in navigator && window.self === window.top) {
  navigator.serviceWorker.register("/harley-aguilar.github.io/utopia/sw.js", {updateViaCache:"none"}).catch(()=>{
    const status=document.querySelector("#pwa-status");
    if(status)status.textContent="Instalação offline indisponível neste navegador.";
  });
}
const install=document.querySelector("#install-app");
if(install)window.addEventListener("beforeinstallprompt",event=>{
  event.preventDefault(); install.hidden=false;
  install.onclick=async()=>{
    await event.prompt();install.hidden=true;
  };
});
