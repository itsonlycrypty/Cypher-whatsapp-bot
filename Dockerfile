FROM node:20-slim

WORKDIR /app

# Install git so npm can download GitHub-based dependencies like Baileys
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

EXPOSE 3000

CMD ["npm", "start"]
