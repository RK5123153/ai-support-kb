# 在 VSCode 中调试 Java 后端

> 适用于 Maven / Gradle 项目，尤其是 Spring Boot。

下面以一个经典的 Spring Boot 入门应用为例：启动类是 `com.example.demo.DemoApplication`，`HelloController` 提供 `GET /hello` 接口。

## 1. 配置从哪里来？

严格说，**Java 也需要配置，只是配置通常由扩展自动生成**。

VSCode 的 Java 扩展（**Extension Pack for Java**）提供 Java 语言服务器、构建工具支持和调试器。它会读取 `pom.xml` / `build.gradle`，知道源码目录、依赖 classpath 和主类，因此按 F5 时可以自动推断启动方式并生成 `.vscode/launch.json`。

只有在多模块、指定 Spring profile、传 JVM 参数或远程 attach 等场景，才需要手动修改或补充配置。生成的 `launch.json` 可以提交到仓库，供团队共享。

## 2. 环境准备

1. **安装 JDK**：Java 8 / 11 / 17 / 21 均可，需与项目匹配。命令行验证：
   ```bash
   java -version
   javac -version
   ```
2. **配置 `JAVA_HOME`**，并确认 `%JAVA_HOME%\bin` 在 `PATH` 中。
   ```powershell
   echo $env:JAVA_HOME
   ```
3. **安装 VSCode 扩展**：搜索并安装 **Extension Pack for Java**（微软官方），它包含：
   - Language Support for Java
   - Debugger for Java
   - Maven for Java / Gradle for Java
   - Test Runner for Java
4. **Spring Boot 项目**建议再装 **Spring Boot Dashboard**，能在侧边栏直接启动/调试应用。
5. **构建工具**：Maven 或 Gradle（项目自带 `pom.xml` 或 `build.gradle` 即可，通常不用单独全局安装）。
6. 打开项目时，**打开包含 `pom.xml` / `build.gradle` 的目录**，而不是只打开 `src` 子目录。

## 3. 方式一：自动生成配置（推荐）

1. 打开任意一个 `.java` 文件，等右下角 Java 语言服务器完成项目导入（首次会下载依赖，稍慢）。
2. 在 main 方法或业务代码行号左侧点击打断点。
3. 按 `F5`，VSCode 会依次询问：
   - 选择调试器：选 **Java**；
   - 选择项目类型：Java / Spring Boot；
   - 选择主类：例如 `com.example.demo.DemoApplication`。
4. 选择完成后 VSCode 会自动生成 `.vscode/launch.json`，以后直接按 F5 即可。

如果已经生成过，可在「运行和调试」面板点“创建 launch.json 文件”重新生成。

## 4. 方式二：手写 launch.json（Spring Boot 示例）

自动生成的配置不满足需求时（比如多模块、指定 profile、传参数），可以手动改：

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "type": "java",
      "name": "Debug Spring Boot",
      "request": "launch",
      "mainClass": "com.example.demo.DemoApplication",
      "projectName": "demo",
      "cwd": "${workspaceFolder}",
      "args": "",
      "vmArgs": "-Dspring.profiles.active=dev",
      "env": {
        "SPRING_DATASOURCE_URL": "jdbc:postgresql://127.0.0.1:5432/demo"
      }
    }
  ]
}
```

| 字段 | 作用 |
| --- | --- |
| `type` | 固定为 `java` |
| `request` | `launch` 启动新进程；`attach` 连接已有进程 |
| `mainClass` | 带 `main` 方法的类全名 |
| `projectName` | 多模块项目中指定模块名，单模块可省略 |
| `cwd` | 工作目录 |
| `args` | 传给程序的命令行参数 |
| `vmArgs` | JVM 参数，如 profile、堆大小 |
| `env` | 环境变量 |

## 5. 方式三：Attach 到已运行的 JVM

适合应用由脚本、Docker 或外部容器启动的场景。先让 JVM 开启调试端口：

```bash
java -agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=*:5005 -jar app.jar
```

`launch.json` 配置：

```json
{
  "type": "java",
  "name": "Attach to JVM",
  "request": "attach",
  "hostName": "localhost",
  "port": 5005
}
```

`suspend=n` 表示应用正常启动；改成 `suspend=y` 会等待调试器连接后才继续执行。Java 9+ 建议用 `address=*:5005`，只写端口在某些版本只绑定 localhost。

## 6. 实操步骤（Spring Boot）

1. 用 VSCode 打开项目根目录（能看到 `pom.xml` 或 `build.gradle`）。
2. 等待 Java 项目导入完成，确认下方问题面板没有依赖错误。
3. 打开 `src/main/java/com/example/demo/HelloController.java`，在 `hello()` 方法里打断点。
4. 按 `F5`，选择对应配置（首次按第 3 节生成）。
5. 控制台出现 `Started DemoApplication` 后，访问 `http://localhost:8080/hello` 触发接口。
6. 命中断点后查看「变量」「调用堆栈」「监视」，必要时用「调试控制台」求值。

## 7. 热更新说明

Java 调试器支持基础的 **Hot Code Replace（热替换）**：在断点暂停时修改方法体并保存，继续执行即可生效。限制是不能改方法签名、类结构、注解等，较大改动仍需重启。需要完整热重载可配合 Spring DevTools 或 JRebel。

## 8. 常用快捷键

| 快捷键 | 作用 |
| --- | --- |
| `F5` | 启动调试 / 继续运行 |
| `F9` | 切换断点 |
| `F10` | 单步跳过 |
| `F11` | 单步进入 |
| `Shift + F11` | 跳出当前函数 |
| `Ctrl + Shift + D` | 打开调试面板 |
| `Ctrl + Shift + Y` | 打开调试控制台 |

## 9. 常见问题

| 现象 | 原因与处理 |
| --- | --- |
| 提示 No Java projects found | 打开的不是项目根目录，或语言服务器还没导入完；等导入完成或执行 Maven/Gradle reload |
| 找不到主类 | `mainClass` 写错，或在多模块项目里没指定 `projectName` |
| 断点不生效 | 编译时没带调试信息；Maven/Gradle 默认带 `-g`，检查是否手动关掉 |
| Attach 连接被拒绝 | JVM 没加 `-agentlib:jdwp` 参数，或端口/主机不对 |
| JDK 版本报错 | 项目要求的 Java 版本与 `JAVA_HOME` 不一致，切换 JDK 后重载项目 |
| 改了代码不生效 | 超出 Hot Code Replace 能力范围，重启调试会话 |
