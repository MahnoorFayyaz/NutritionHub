FROM node:20-alpine

WORKDIR /app

COPY package*.json ./
COPY backend/package*.json ./backend/

RUN npm install --prefix backend
RUN npm install

COPY . .

EXPOSE 5000

CMD ["node", "backend/server.js"]
