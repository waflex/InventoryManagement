# Use Node.js 22 as base image
FROM node:22.14.0

# Create app directory
WORKDIR /usr/src/app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install

# Copy app source
COPY . .

# Expose port defined by env (default 4000)
EXPOSE 4000

# Start the application
CMD [ "npm", "run", "dev" ]