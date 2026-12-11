import Chunk from "../Chunk.js";

export default class ChunkProvider {

    constructor(world) {
        this.world = world;
        this.chunks = new Map();
    }

    chunkExists(x, z) {
        let index = x + (z << 16);
        let chunk = this.chunks.get(index);
        return typeof chunk !== 'undefined';
    }

    getChunkAt(x, z) {
        let index = x + (z << 16);
        let chunk = this.chunks.get(index);
        if (typeof chunk === 'undefined') {
            chunk = this.loadChunk(x, z);
        }
        return chunk;
    }

    generateChunk(x, z) {
        let chunk = new Chunk(this.world, x, z);
        chunk.generateSkylightMap();
        chunk.generateBlockLightMap();
        return chunk;
    }

    populateChunk(chunk) {

    }

    loadChunk(x, z) {
        let index = x + (z << 16);
        let chunk = this.generateChunk(x, z)

        // Register and mark as loaded
        chunk.loaded = true;
        this.chunks.set(index, chunk);

        this.populateChunk(chunk);

        // Register in three.js
        this.world.group.add(chunk.group);

        return chunk;
    }

    unloadChunk(x, z) {
        let index = x + (z << 16);
        let chunk = this.chunks.get(index);
        if (typeof chunk === 'undefined') {
            return;
        }

        // Release the meshes and GPU buffers of the chunk
        chunk.dispose();

        // Remove from three.js
        if (chunk.group.parent !== null) {
            chunk.group.parent.remove(chunk.group);
        }

        this.chunks.delete(index);
    }

    /**
     * Unload every chunk and release all of its render resources. Used when a
     * world is unloaded so GPU buffers do not leak across worlds.
     */
    unloadAllChunks() {
        // Snapshot first because unloading mutates the map during iteration
        let chunks = Array.from(this.chunks.values());
        for (let chunk of chunks) {
            this.unloadChunk(chunk.x, chunk.z);
        }
    }

    getChunks() {
        return this.chunks;
    }

}