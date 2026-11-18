
import {
    openSync, writeSync, readSync,
    existsSync, closeSync,
    mkdirSync, ftruncateSync,
    fstatSync, rmSync,
} from "node:fs"


// ===== JavaScript IO System =====

class NodeDatabaseConfig {
    static bufs = {}
    static get(path) {
        this.bufs[path] = this.bufs[path] ?? new NodeBStream(path);
        return this.bufs[path]
    }
    static GetFullPath(path) {
    	// this root is relative to Main.js, not this load.js
        let root = "../db_root/";
        if (!existsSync(root)) {
            mkdirSync(root);
        }
        return root + path;
    }

    CacheLength() {
        return 1024n * 1024n * 64n;
    }
    FileIncSize() {
        return 1024n * 1024n * 1n;
    }
    SwapFileBuffer() {
        return 1024n * 512n
    }

    CreateStream(path, access) {
        return NodeDatabaseConfig.get(path);
    }
    ExistsStream(path) {
        path = NodeDatabaseConfig.GetFullPath(path);
        return existsSync(path);
    }

    DeleteStream(path) {
        let o = NodeDatabaseConfig.bufs[path];
        if (o) {
            closeSync(o.int8View);
        }
        NodeDatabaseConfig.bufs[path] = undefined;
        
        path = NodeDatabaseConfig.GetFullPath(path);
        if (existsSync(path)) {
            rmSync(path);
        }
        return true;
    }
}

class NodeBStream {
    constructor(_path) {
        this.path = _path;
        _path = NodeDatabaseConfig.GetFullPath(_path);
        if (!existsSync(_path)) {
            let f = openSync(_path, "w");
            ftruncateSync(f, 0);
            closeSync(f);
        }

        this.int8View = openSync(_path, "r+");
    }

    Read(position, buffer, offset, count) {
        return BigInt(readSync(this.int8View, buffer, Number(offset), Number(count), Number(position)));
    }

    Write(position, buffer, offset, count) {
        writeSync(this.int8View, buffer, Number(offset), Number(count), Number(position));
    }

    Length() {
        let s = fstatSync(this.int8View, {
            bigint: true
        });
        return BigInt(s.size);
    }

    SetLength(value) {
        ftruncateSync(this.int8View, Number(value));
    }

}

// ===== JavaScript VM =====
import { InitWasmDatabaseConfigObject } from "./teavm/classes.js";
const initObj = InitWasmDatabaseConfigObject(new NodeDatabaseConfig());
const DBHelper = initObj.DBHelper.bind(initObj);
const DBWasm   = initObj.DBWasm.bind(initObj);


// ===== export functions =====
export function db_echo(obj) {
    return DBHelper().echo(obj);
}

export function db_debug_deletefile(addr) {
    if (JsBoxNode.backends[addr]) {
        throw new Error("close database before delete, " + addr);
    }
    return DBHelper().db_debug_deletefile(addr);
}

export class JsBoxNode {
    static backends = {}

    /**
     * @type {AutoBoxGen}
     */
    #auto = null;

    #addr = 0;
    constructor(addr = 1) {
        this.#addr = addr
    }

    #init() {
        if (this.#addr == 0) {
            throw new Error("Closed");
        }
        if (JsBoxNode.backends[this.#addr]) {
            return JsBoxNode.backends[this.#addr];
        }
        JsBoxNode.backends[this.#addr] = DBWasm(this.#addr);
        return JsBoxNode.backends[this.#addr];
    }

    /**
     * @returns @type {JsBoxConfigNode}
     */
    get_config() {
        //close db before re-config
        const cfg = this.#init().get_config();
        return new JsBoxConfigNode(cfg);

    }

    open() {
        this.#auto = this.#init().open_doc();
        return this;
    }

    close() {
        // close the database, not the FileSystem,
        // the FileSystem stays opened until the Node ends.
        if (this.#auto != null) {
            this.#auto.close_db();
            this.#auto = null;
        }
        if (this.#addr != 0) {
            JsBoxNode.backends[this.#addr] = undefined;
            this.#addr = 0;
        }
    }

    // ==== methods ====

    /**
     * @returns {BigInt}
     */
    new_id(index = 0, step = 1) {
        return this.#auto.new_id(index, step);
    }

    /**
     * @param {String} table 
     * @param {Object} obj 
     * @returns {Boolean}
     */
    insert(table, obj) {
        return this.#auto.insert(table, obj);
    }
    /**
     * @param {String} table 
     * @param {Object} obj 
     * @returns {Boolean}
     */
    update(table, obj) {
        return this.#auto.update(table, obj);
    }
    /**
     * @param {String} table 
     * @param {Object} obj 
     * @returns {Boolean}
     */
    replace(table, obj) {
        return this.#auto.replace(table, obj);
    }

    /**
     * @param {String} table 
     * @param  {...any} key 
     * @returns @type {Boolean}
     */
    delete(table, ...key) {
        return this.#auto.delete(table, key);
    }

    /**
     * 
     * @param {String} table 
     * @param  {...any} key 
     * @returns {Object}
     */
    get(table, ...key) {
        return this.#auto.get(table, key);
    }

    /**
     * 
     * @param {String} ql 
     * @param  {...any} params 
     * @returns {Object[]}
     */
    select(ql, ...params) {
        return this.#auto.select(ql, params);
    }

    /**
     * 
     * @param {String} ql 
     * @param  {...any} params 
     * @returns {BigInt}
     */
    count(ql, ...params) {
        return this.#auto.count(ql, params);
    }
}


export class JsBoxConfigNode {

    /**
     * @type {DatabaseConfigGen}
     */
    #cfg = null;
    constructor(cfg) {
        this.#cfg = cfg;
    }
    /**
     * @param {Object} protoType 
     * @param {String} tableName 
     * @param  {...String} key 
     */
    ensure_table(protoType, tableName, ...key) {
        this.#cfg.ensure_table(protoType, tableName, key);
        return this;
    }
    /**
     * @param {Object} protoType 
     * @param {String} tableName 
     * @param {Boolean} isUnique 
     * @param  {...String} names  
     */
    ensure_index(protoType, tableName, isUnique, ...names) {
        this.#cfg.ensure_index(protoType, tableName, isUnique, names);
        return this;
    }
    /**
     * @param {Object} protoType 
     * @param {String} tableName 
     * @param  {...String} names 
     */
    ensure_increment(protoType, tableName, ...names) {
        this.#cfg.ensure_increment(protoType, tableName, names);
        return this;
    }

}

//========== DEBUG ==========================//
export function print(...msg) {
    console.log(...msg);
}

export async function pause(msg) {
    try {
        const readline = await import("readline");
        const t = readline.createInterface(process.stdin, process.stdout);
        t.question(msg, (b) => {
            t.close();
        });
    } catch (e) {
        print(msg);
        return e;
    }
}

export function is_node() {
    if (typeof process === "object" && "argv" in process) {
        return true;
    } else {
        return false;
    }
}


function is_main() {
    try {
        return import.meta.url === import.meta.resolve(process.argv[1]);
    } catch {
        return false;
    }
}


