# ASHER BOT MAKER - proyecto inicial

## Qué incluye
- Panel web adaptable a móvil.
- Servidor Node.js + Express.
- Base de conexión WhatsApp mediante código de vinculación (Baileys).
- Comandos funcionales iniciales: `/menu`, `.registrar`, `.profile`, `.balance`, `.daily`.
- `/modadmin on` y `/modadmin off` por grupo (solo administrador del grupo o propietario puede cambiarlo).
- Ajustes básicos y almacenamiento JSON local.

## Importante
Este proyecto usa Baileys, una biblioteca comunitaria no oficial que se conecta a WhatsApp Web. No es una API oficial de Meta. Puede dejar de funcionar por cambios de WhatsApp y existe riesgo de restricciones de cuenta. Probá con un número secundario. No uses el bot para spam ni automatización abusiva.

El panel no debe exponerse públicamente sin contraseña y HTTPS. Configurá `DASHBOARD_PASSWORD` y `BOT_OWNER` en `.env`. No compartás `auth_info/`, códigos de vinculación ni credenciales.

## Requisitos
- Node.js 20 o superior.
- Un servidor/hosting que permita procesos Node persistentes y almacenamiento persistente.
- Conexión a internet.

## Ejecución local
1. Instalá Node.js 20+.
2. Descomprimí el ZIP.
3. En esta carpeta ejecutá `npm install`.
4. Copiá `.env.example` a `.env`.
5. Configurá `BOT_OWNER` con tu número internacional y `DASHBOARD_PASSWORD` con una contraseña larga.
6. Ejecutá `npm start`.
7. Abrí `http://localhost:3000`.

## Estado de las funciones
Las funciones IA, generación de imágenes, stickers (incluido sticker con audio), descargas, horóscopos, tienda/mercado, cumpleaños automáticos y filtros antimalware avanzados NO están implementados todavía. Requieren proveedores, reglas, permisos, almacenamiento e integraciones adicionales. El panel de diseño anterior es una maqueta; esta carpeta contiene el primer esqueleto ejecutable.

## Siguiente etapa
Completar módulos de perfiles y economía con una base de datos robusta (SQLite/PostgreSQL), luego integrar IA y proveedores de media, y después moderación/seguridad avanzada.
