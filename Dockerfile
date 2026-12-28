# Use Node.js 22 as base image
FROM node:22.14.0

# Create app directory
WORKDIR /usr/src/app

# Copy package files
COPY package.json pnpm-lock.yaml ./

# Install dependencies
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack pnpm install --frozen-lockfile --ignore-scripts

# Copy app source
COPY . .

# Expose port defined by env (default 4000)
EXPOSE 4000

# Start the application
CMD [ "corepack", "pnpm", "run", "dev" ]