// SR-3D front-end: loads STL, estimates volume, computes weight & price.
// Default materials and densities/prices (editable in admin.html)
const defaultMaterials = {
  "PLA": { density: 1.25, price_per_g: 6.5 },
  "ABS": { density: 1.04, price_per_g: 8.0 },
  "PVA": { density: 1.19, price_per_g: 10.0 },
  "PETG": { density: 1.27, price_per_g: 9.0 }
};

function loadMaterials() {
  const saved = localStorage.getItem("sr3d_materials");
  if (saved) return JSON.parse(saved);
  localStorage.setItem("sr3d_materials", JSON.stringify(defaultMaterials));
  return defaultMaterials;
}

let materials = loadMaterials();

const materialSelect = document.getElementById("materialSelect");
function populateMaterials() {
  materialSelect.innerHTML = "";
  Object.keys(materials).forEach(k => {
    const opt = document.createElement("option");
    opt.value = k; opt.textContent = `${k} — ₹${materials[k].price_per_g}/g`;
    materialSelect.appendChild(opt);
  });
}
populateMaterials();

let currentMesh = null;
let currentVolumeCM3 = null;
let lastWeightGrams = 0;
let lastPriceINR = 0;
let lastMaterial = "";
let lastFileName = "no-file";

const priceEl = document.getElementById("price");
const volEl = document.getElementById("vol");
const weightEl = document.getElementById("weight");
const manualWeight = document.getElementById("manualWeight");

function updatePrice() {
  const mat = materialSelect.value;
  lastMaterial = mat;
  const pricePerG = materials[mat].price_per_g;
  let grams;
  if (manualWeight.value && Number(manualWeight.value) > 0) {
    grams = Number(manualWeight.value);
  } else if (currentVolumeCM3) {
    // weight = volume(cm3) * density (g/cm3)
    grams = currentVolumeCM3 * materials[mat].density;
  } else {
    grams = 0;
  }
  grams = Math.max(0, +grams.toFixed(2));
  const total = +(grams * pricePerG).toFixed(2);
  lastWeightGrams = grams;
  lastPriceINR = total;
  priceEl.textContent = total === 0 ? "—" : `₹ ${total} (₹${pricePerG}/g)`;
  weightEl.textContent = grams === 0 ? "—" : `${grams} g`;
}

materialSelect.addEventListener("change", updatePrice);
manualWeight.addEventListener("input", updatePrice);

// File upload + three.js viewer for STL
const fileInput = document.getElementById("fileInput");
const uploadArea = document.getElementById("uploadArea");
const viewer = document.getElementById("viewer");

let renderer, scene, camera, controls;

function initThree() {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(viewer.clientWidth, viewer.clientHeight);
  renderer.setClearColor(0x111111);
  viewer.innerHTML = "";
  viewer.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, viewer.clientWidth / viewer.clientHeight, 0.1, 1000);
  camera.position.set(0, 0, 100);
  const light = new THREE.DirectionalLight(0xffffff, 1);
  light.position.set(0,1,1).normalize();
  scene.add(light);
  scene.add(new THREE.AmbientLight(0x404040, 1.2));

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enablePan = true;
  animate();
}

function animate() {
  requestAnimationFrame(animate);
  controls && controls.update();
  renderer && renderer.render(scene, camera);
}

function clearScene() {
  if (!scene) return;
  while (scene.children.length > 0) {
    scene.remove(scene.children[0]);
  }
}

function loadSTL(file) {
  const reader = new FileReader();
  reader.onload = function(e) {
    const contents = e.target.result;
    const loader = new THREE.STLLoader();
    const geometry = loader.parse(contents);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: 0x8fbcd4, metalness:0.1, roughness:0.7 });
    const mesh = new THREE.Mesh(geometry, material);
    clearScene();
    scene.add(mesh);
    // center and scale
    geometry.computeBoundingBox();
    const bbox = geometry.boundingBox;
    const size = new THREE.Vector3();
    bbox.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z);
    const scale = 80 / maxDim;
    mesh.scale.set(scale, scale, scale);
    geometry.computeBoundingBox();
    // compute volume in mm^3 -> convert to cm^3 (1 cm3 = 1000 mm3)
    const vol_mm3 = meshVolume(geometry) * Math.pow(scale,3);
    const vol_cm3 = vol_mm3 / 1000;
    currentVolumeCM3 = +(vol_cm3.toFixed(2));
    volEl.textContent = currentVolumeCM3;
    updatePrice();
    // store file name for WA message
    lastFileName = file.name || lastFileName;
    // show filename below viewer (optional)
    showFileName();
    // position camera
    mesh.position.set(0,0,0);
    camera.position.set(0, 0, Math.max(100, maxDim*scale * 2.5));
    controls.update();
  };
  // read as array buffer for STLLoader
  reader.readAsArrayBuffer(file);
}

function showFileName() {
  let el = document.getElementById("fileNameDisplay");
  if (!el) {
    el = document.createElement("div");
    el.id = "fileNameDisplay";
    el.style.marginTop = "8px";
    el.style.color = "#374151";
    el.style.fontSize = "0.95rem";
    document.querySelector(".preview-card").appendChild(el);
  }
  el.textContent = "Selected file: " + lastFileName;
}

// Triangle-based volume computation for BufferGeometry
function meshVolume(geometry) {
  // ensure geometry is indexed and has position attribute
  const pos = geometry.attributes.position.array;
  let vol = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i], ay = pos[i+1], az = pos[i+2];
    const bx = pos[i+3], by = pos[i+4], bz = pos[i+5];
    const cx = pos[i+6], cy = pos[i+7], cz = pos[i+8];
    vol += signedVolumeOfTriangle(ax,ay,az,bx,by,bz,cx,cy,cz);
  }
  return Math.abs(vol);
}
function signedVolumeOfTriangle(ax,ay,az,bx,by,bz,cx,cy,cz){
  return (1.0/6.0) * (
    ax*(by*cz - bz*cy) -
    ay*(bx*cz - bz*cx) +
    az*(bx*cy - by*cx)
  );
}

// Drag & drop
uploadArea.addEventListener("dragover", e => { e.preventDefault(); uploadArea.classList.add('drag'); });
uploadArea.addEventListener("dragleave", e => { uploadArea.classList.remove('drag'); });
uploadArea.addEventListener("drop", e => { e.preventDefault(); uploadArea.classList.remove('drag'); if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]); });
fileInput.addEventListener("change", e => { if (e.target.files.length) handleFile(e.target.files[0]); });

function handleFile(file) {
  if (!file.name.toLowerCase().endsWith('.stl')) { alert('Only STL supported in this package.'); return; }
  loadSTL(file);
}

window.addEventListener('resize', () => {
  if(!renderer) return;
  renderer.setSize(viewer.clientWidth, viewer.clientHeight);
  camera.aspect = viewer.clientWidth / viewer.clientHeight;
  camera.updateProjectionMatrix();
});

// Init viewer
initThree();

// Admin updates materials if localStorage changed in another tab
window.addEventListener('storage', () => { materials = loadMaterials(); populateMaterials(); updatePrice(); });

// WhatsApp button: composes a message including the filename and prompts for name/phone
document.addEventListener('DOMContentLoaded', () => {
  const waBtn = document.getElementById("waButton");
  if (!waBtn) return;
  waBtn.addEventListener("click", () => {
    const mat = lastMaterial || materialSelect.value || Object.keys(materials)[0];
    const grams = lastWeightGrams || (currentVolumeCM3 ? +(currentVolumeCM3 * materials[mat].density).toFixed(2) : 0);
    const total = lastPriceINR || +(grams * materials[mat].price_per_g).toFixed(2);

    // prompt for customer name and phone (optional but useful for orders)
    const custName = prompt("Enter your name for the order (or leave blank):", "") || "N/A";
    const custPhone = prompt("Enter your phone number (or leave blank):", "") || "N/A";
    const fileLabel = lastFileName || "not provided";

    const lines = [
      `Hello SR-3D, I want to place a 3D printing order.`,
      `Name: ${custName}`,
      `Phone: ${custPhone}`,
      `Material: ${mat}`,
      `Weight (g): ${grams}`,
      `Estimated price (INR): ₹${total}`,
      `File: ${fileLabel}`,
      `Please confirm and tell me how to send the file if needed.`
    ];
    const msg = encodeURIComponent(lines.join("\n"));
    // change this number if needed
    const waNumber = "918210372449";
    window.open(`https://wa.me/${waNumber}?text=${msg}`, "_blank");
  });
});
