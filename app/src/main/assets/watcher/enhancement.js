'use strict';

// Anime4K Restore CNN Soft S shader weights and license are in restore-cnn.glsl.
// The original four MPV passes are compiled into WebGL2 fragment programs.
class WatcherEnhancement {
    constructor(video, canvas, status) {
        this.video = video;
        this.canvas = canvas;
        this.status = status;
        this.mode = 'off';
        this.ticket = 0;
        this.thermal = 0;
        this.resources = null;
    }

    stop() {
        this.ticket++;
        if (this.frameId != null) {
            if (this.video.cancelVideoFrameCallback && this.nativeFrame) this.video.cancelVideoFrameCallback(this.frameId);
            else cancelAnimationFrame(this.frameId);
        }
        this.frameId = null;
        this.canvas.hidden = true;
        if (this.resources) {
            const { gl, textures, framebuffers, programs } = this.resources;
            textures.forEach(resource => gl.deleteTexture(resource));
            framebuffers.forEach(resource => gl.deleteFramebuffer(resource));
            programs.forEach(resource => gl.deleteProgram(resource));
            this.resources = null;
        }
    }

    setThermal(value) {
        if ((value >= 3) !== (this.thermal >= 3)) {
            this.thermal = value;
            if (this.video.srcObject) this.start(this.mode);
        } else this.thermal = value;
    }

    async start(mode) {
        this.stop();
        this.mode = mode;
        const ticket = this.ticket;
        if (mode === 'off' || !this.video.srcObject) { this.status('İyileştirme izleyici cihazda uygulanır.'); return; }
        if (this.thermal >= 3) { this.status('Cihaz ısındığı için orijinal görüntü gösteriliyor.'); return; }
        try {
            const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
            if (!gl) throw new Error('WebGL2');
            let stages = [{ names: ['MAIN'], shader: WatcherEnhancement.strong }];
            if (mode === 'ai') {
                if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('float framebuffer');
                this.model ??= await fetch('restore-cnn.glsl').then(response => {
                    if (!response.ok) throw new Error('CNN model');
                    return response.text();
                });
                if (ticket !== this.ticket) return;
                stages = this.model.split(/(?=^\/\/!DESC )/m).filter(part => part.startsWith('//!DESC')).map(part => {
                    const names = [...part.matchAll(/^\/\/!BIND (\w+)$/gm)].map(match => match[1]);
                    const save = part.match(/^\/\/!SAVE (\w+)$/m)[1];
                    const builtIns = names.map(name => `
uniform sampler2D ${name};
#define ${name}_pos uv
#define ${name}_tex(p) texture(${name},p)
#define ${name}_texOff(o) texture(${name},uv+(o)/size)
`).join('\n');
                    const body = part.replace(/^\/\/!.*$/gm, '');
                    const result = save === 'MAIN' ? 'vec4(hook().rgb,1.0)' : 'hook()';
                    return { names, save, shader: builtIns + body + '\nvoid main(){color=' + result + ';}' };
                });
                if (stages.length !== 4) throw new Error('CNN stages');
            }
            if (ticket !== this.ticket) return;
            const textures = [this.texture(gl)];
            const framebuffers = [];
            const programs = [];
            this.resources = { gl, framebuffers, programs, textures };
            for (let index = 0; index < stages.length; index++) {
                programs.push(this.program(gl, stages[index].shader));
                if (index === stages.length - 1) continue;
                textures.push(this.texture(gl));
                framebuffers.push(gl.createFramebuffer());
            }
            let w = 0, h = 0, lastVideoTime = -1;
            const limit = mode === 'ai' ? 960 : 1920;
            const render = () => {
                if (ticket !== this.ticket) return;
                try {
                    const { video } = this;
                    if (video.readyState < 2 || video.currentTime === lastVideoTime || !video.videoWidth) return this.next(render);
                    lastVideoTime = video.currentTime;
                    if (Math.max(video.videoWidth, video.videoHeight) > limit) {
                        throw new Error('Çözünürlük işlem bütçesini aşıyor.');
                    }
                    if (video.videoWidth !== w || video.videoHeight !== h) {
                        w = this.canvas.width = video.videoWidth;
                        h = this.canvas.height = video.videoHeight;
                        for (let index = 0; index < framebuffers.length; index++) {
                            gl.bindTexture(gl.TEXTURE_2D, textures[index + 1]);
                            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
                            gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[index]);
                            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textures[index + 1], 0);
                            if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer');
                        }
                    }
                    gl.activeTexture(gl.TEXTURE0);
                    gl.bindTexture(gl.TEXTURE_2D, textures[0]);
                    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
                    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
                    gl.viewport(0, 0, w, h);
                    const outputs = new Map([['MAIN', textures[0]]]);
                    stages.forEach((stage, index) => {
                        const program = programs[index];
                        gl.useProgram(program);
                        gl.uniform2f(gl.getUniformLocation(program, 'size'), w, h);
                        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffers[index] || null);
                        stage.names.forEach((name, n) => {
                            gl.activeTexture(gl.TEXTURE0 + n);
                            gl.bindTexture(gl.TEXTURE_2D, outputs.get(name));
                            gl.uniform1i(gl.getUniformLocation(program, name), n);
                        });
                        gl.drawArrays(gl.TRIANGLES, 0, 3);
                        if (framebuffers[index]) outputs.set(stage.save, textures[index + 1]);
                    });
                    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error('GPU');
                    this.canvas.hidden = false;
                    this.next(render);
                } catch (error) {
                    this.stop();
                    this.status(mode === 'ai' ? 'AI bu görüntüde çalıştırılamadı. Orijinal görüntü gösteriliyor.' : 'Güçlü mod durdu. Orijinal görüntü gösteriliyor.');
                }
            };
            this.status(mode === 'ai' ? 'AI ile düzeltme · Ücretsiz, cihazda çalışan CNN' : 'Güçlü · GPU keskinleştirme');
            this.next(render);
        } catch (error) {
            if (ticket !== this.ticket) return;
            this.stop();
            this.status('Bu cihazda GPU modu açılamadı. Orijinal görüntü gösteriliyor.');
        }
    }

    next(render) {
        this.nativeFrame = Boolean(this.video.requestVideoFrameCallback);
        this.frameId = this.nativeFrame ? this.video.requestVideoFrameCallback(render) : requestAnimationFrame(render);
    }

    texture(gl) {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return texture;
    }

    program(gl, fragment) {
        const compile = (type, code) => {
            const shader = gl.createShader(type);
            gl.shaderSource(shader, code);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                const error = gl.getShaderInfoLog(shader);
                gl.deleteShader(shader);
                throw new Error(error);
            }
            return shader;
        };
        const vertex = compile(gl.VERTEX_SHADER, `#version 300 es
out vec2 uv;
void main() {
    vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    uv = p;
    gl_Position = vec4(p * 2.0 - 1.0, 0, 1);
}`);
        const program = gl.createProgram();
        try {
            const shader = compile(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;\nin vec2 uv;\nuniform vec2 size;\nout vec4 color;\n' + fragment);
            gl.attachShader(program, vertex);
            gl.attachShader(program, shader);
            gl.linkProgram(program);
            gl.deleteShader(shader);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
            return program;
        } catch (error) {
            gl.deleteProgram(program);
            throw error;
        } finally { gl.deleteShader(vertex); }
    }

    static strong = `
uniform sampler2D MAIN;
void main() {
    vec2 d = 1.0 / size;
    vec3 c = texture(MAIN, uv).rgb;
    vec3 l = texture(MAIN, uv - vec2(d.x, 0)).rgb;
    vec3 r = texture(MAIN, uv + vec2(d.x, 0)).rgb;
    vec3 t = texture(MAIN, uv + vec2(0, d.y)).rgb;
    vec3 b = texture(MAIN, uv - vec2(0, d.y)).rgb;
    vec3 low = min(c, min(min(l, r), min(t, b)));
    vec3 high = max(c, max(max(l, r), max(t, b)));
    vec3 detail = c - 0.25 * (l + r + t + b);
    float strength = smoothstep(0.025, 0.18, length(high - low)) * .6;
    color = vec4(clamp(c + detail * strength, low - .018, high + .018), 1);
}`;
}
