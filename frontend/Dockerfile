FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY --from=build /app/dist/frontend/browser ./dist
CMD ["echo 'Frontend image is built into backend image for single-service demo deploy'"]
