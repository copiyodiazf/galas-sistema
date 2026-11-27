# Croquis del Estadio Arena que mandó la escuela (EPA, 27/11/2026): de la imagen de WhatsApp salen
#   - assets/croquis/croquis-mail.jpg: la imagen entera para el mail de bienvenida, con "CROKIS" corregido a "CROQUIS"
#   - assets/croquis/plano-{800,1155}.webp: solo el plano (sin el encabezado ni las referencias), base del plano animado
#     de la página (la página dibuja encima luces, público y patinadoras; las medidas están en index.html → PLANO)
# Uso: python herramientas/croquis-epa.py <croquis.jpeg> <Montserrat-Italic[wght].ttf>
#   (la fuente: github.com/google/fonts → ofl/montserrat; va la itálica variable, en 800)
import sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

origen, fuente = Path(sys.argv[1]), sys.argv[2]
salida = Path(__file__).resolve().parent.parent / 'temas' / 'epa' / 'assets' / 'croquis'
salida.mkdir(parents=True, exist_ok=True)
im = Image.open(origen).convert('RGB')
assert im.size == (1536, 1024), f'el croquis medía 1536x1024 y este mide {im.size}: revisar las medidas'

# 1) "CROKIS GENERAL" → "CROQUIS GENERAL": se borran las letras blancas del pincelazo azul (inpaint) y se escribe de nuevo
caja = (585, 119, 955, 162)                      # dentro del pincelazo, alrededor del texto
a = np.asarray(im).copy()
x0, y0, x1, y1 = caja
zona = a[y0:y1, x0:x1].astype(int)
blanco = (zona.min(axis=2) > 150) & ((zona.max(axis=2) - zona.min(axis=2)) < 90)
mascara = np.zeros(a.shape[:2], np.uint8)
mascara[y0:y1, x0:x1][blanco] = 255
mascara = cv2.dilate(mascara, np.ones((5, 5), np.uint8), iterations=2)
limpio = cv2.inpaint(cv2.cvtColor(a, cv2.COLOR_RGB2BGR), mascara, 6, cv2.INPAINT_TELEA)
mail = Image.fromarray(cv2.cvtColor(limpio, cv2.COLOR_BGR2RGB))
f = ImageFont.truetype(fuente, 36)
f.set_variation_by_axes([800])
texto = 'CROQUIS GENERAL'
d = ImageDraw.Draw(mail)
l, t, r, b = d.textbbox((0, 0), texto, font=f)
ancho_max = 352                                  # el original ocupaba 610→928; con una letra más, un poco más ancho
if r - l > ancho_max:
    f = ImageFont.truetype(fuente, round(36 * ancho_max / (r - l)))
    f.set_variation_by_axes([800])
    l, t, r, b = d.textbbox((0, 0), texto, font=f)
cx, cy = 769, 140                                # centro del texto original
d.text((cx - (r - l) / 2 - l, cy - (b - t) / 2 - t), texto, font=f, fill=(255, 255, 255))
mail.resize((1160, round(1024 * 1160 / 1536)), Image.LANCZOS).save(salida / 'croquis-mail.jpg', quality=84, optimize=True, progressive=True)

# 2) El plano para la página: sin el encabezado (arriba) ni las referencias (a la derecha); las arma la página
plano = im.crop((0, 168, 1155, 1024))            # 1155x856; la página resta 168 a las medidas del croquis
for w in (800, 1155):
    p = plano if w == 1155 else plano.resize((w, round(856 * w / 1155)), Image.LANCZOS)
    p.save(salida / f'plano-{w}.webp', quality=86, method=6)
print('listo:', ', '.join(sorted(x.name for x in salida.iterdir())))
