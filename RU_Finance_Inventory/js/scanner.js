/**
 * กล้องสแกน QR Code และบาร์โค้ดกล่อง (Barcode_Box) ด้วยไลบรารี html5-qrcode
 */
(function (global) {
  let qrInstance = null;
  let isScanning = false;

  const Scanner = {};

  Scanner.start = async function (elementId, onDecoded, onError) {
    if (typeof global.Html5Qrcode === "undefined") {
      if (onError) onError("ไม่พบไลบรารีสแกน QR (กรุณาตรวจสอบอินเทอร์เน็ต หรือใช้ช่องกรอกรหัสด้านล่าง)");
      return false;
    }

    await Scanner.stop();

    try {
      qrInstance = new global.Html5Qrcode(elementId);
      isScanning = true;

      const config = {
        fps: 10,
        qrbox: function (viewfinderWidth, viewfinderHeight) {
          const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
          const size = Math.max(180, Math.min(260, Math.floor(minEdge * 0.72)));
          return { width: size, height: Math.floor(size * 0.82) };
        },
        aspectRatio: 1.0,
        experimentalFeatures: { useBarCodeDetectorIfSupported: true }
      };

      await qrInstance.start(
        { facingMode: "environment" },
        config,
        function (decodedText) {
          if (!isScanning) return;
          isScanning = false;
          // เล่นเสียงบี๊บสั้น ๆ เมื่อสแกนติด (ถ้าเบราว์เซอร์อนุญาต)
          try {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.value = 880;
            gain.gain.value = 0.08;
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            setTimeout(function () {
              osc.stop();
              ctx.close();
            }, 110);
          } catch (e) {}

          Scanner.stop().finally(function () {
            if (onDecoded) onDecoded(decodedText);
          });
        },
        function () {
          // ignore per-frame scan misses
        }
      );
      return true;
    } catch (err) {
      isScanning = false;
      qrInstance = null;
      let msg = "ไม่สามารถเปิดกล้องได้ กรุณากดอนุญาตการใช้กล้อง หรือเปิดผ่านลิงก์ HTTPS";
      if (err && String(err).includes("NotAllowed")) {
        msg = "กล้องถูกปฏิเสธสิทธิ์ กรุณาอนุญาตการใช้กล้องในเบราว์เซอร์แล้วลองใหม่";
      } else if (err && String(err).includes("NotFound")) {
        msg = "ไม่พบกล้องในอุปกรณ์นี้ กรุณากรอกรหัส SKU / บาร์โค้ด หรือเลือกจากรูปแทน";
      }
      if (onError) onError(msg);
      return false;
    }
  };

  Scanner.stop = async function () {
    isScanning = false;
    if (qrInstance) {
      try {
        await qrInstance.stop();
      } catch (e) {}
      try {
        qrInstance.clear();
      } catch (e) {}
      qrInstance = null;
    }
  };

  Scanner.isActive = function () {
    return isScanning;
  };

  global.Scanner = Scanner;
})(window);
