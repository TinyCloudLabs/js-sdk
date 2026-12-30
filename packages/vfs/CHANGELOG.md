# @tinycloud/vfs

## 0.2.32

### Patch Changes

- Updated dependencies [bcf18b9]
  - @tinycloud/node-sdk@3.43.3

## 0.2.31

### Patch Changes

- Updated dependencies [a608c60]
  - @tinycloud/node-sdk@3.43.2

## 0.2.30

### Patch Changes

- @tinycloud/node-sdk@3.43.1

## 0.2.29

### Patch Changes

- @tinycloud/node-sdk@3.43.0

## 0.2.28

### Patch Changes

- @tinycloud/node-sdk@3.42.2

## 0.2.27

### Patch Changes

- @tinycloud/node-sdk@3.42.0

## 0.2.26

### Patch Changes

- Updated dependencies [b311bc1]
  - @tinycloud/node-sdk@3.41.0

## 0.2.25

### Patch Changes

- @tinycloud/node-sdk@3.40.4

## 0.2.24

### Patch Changes

- @tinycloud/node-sdk@3.40.3

## 0.2.23

### Patch Changes

- @tinycloud/node-sdk@3.40.2

## 0.2.22

### Patch Changes

- 4d778af: A value that an app saved as `application/json` opens as a file with its stored text. Before, reading it failed, and one such value made listing its whole folder fail with `unsupported file payload`. `kv.put` saves objects with that type since the SDK release that contains TC-1001; `kv.batchPut` always did.

  Details: TC-1001

- Updated dependencies [4d778af]
- Updated dependencies [4d778af]
  - @tinycloud/node-sdk@3.40.0

## 0.2.22-beta.19

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.21

## 0.2.22-beta.18

### Patch Changes

- Updated dependencies [f2ce056]
  - @tinycloud/node-sdk@3.14.0-beta.20

## 0.2.22-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.19

## 0.2.22-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.18

## 0.2.22-beta.15

### Patch Changes

- Updated dependencies [52f7d4c]
  - @tinycloud/node-sdk@3.14.0-beta.17

## 0.2.22-beta.14

### Patch Changes

- Updated dependencies [9919d97]
- Updated dependencies [9919d97]
  - @tinycloud/node-sdk@3.14.0-beta.16

## 0.2.22-beta.13

### Patch Changes

- Updated dependencies [171a7b3]
  - @tinycloud/node-sdk@3.14.0-beta.15

## 0.2.22-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.14

## 0.2.22-beta.11

### Patch Changes

- Updated dependencies [3d5cd63]
  - @tinycloud/node-sdk@3.14.0-beta.13

## 0.2.22-beta.10

### Patch Changes

- Updated dependencies [2790836]
  - @tinycloud/node-sdk@3.14.0-beta.12

## 0.2.22-beta.9

### Patch Changes

- Updated dependencies [acb3dd2]
  - @tinycloud/node-sdk@3.14.0-beta.11

## 0.2.22-beta.8

### Patch Changes

- Updated dependencies [778e1e2]
  - @tinycloud/node-sdk@3.14.0-beta.10

## 0.2.22-beta.7

### Patch Changes

- Updated dependencies [fbdbaa7]
- Updated dependencies [fbdbaa7]
  - @tinycloud/node-sdk@3.14.0-beta.8

## 0.2.22-beta.6

### Patch Changes

- Updated dependencies [d382af8]
  - @tinycloud/node-sdk@3.14.0-beta.7

## 0.2.22-beta.5

### Patch Changes

- Updated dependencies [7d438ee]
  - @tinycloud/node-sdk@3.14.0-beta.6

## 0.2.22-beta.4

### Patch Changes

- Updated dependencies [2cb453f]
  - @tinycloud/node-sdk@3.14.0-beta.5

## 0.2.22-beta.3

### Patch Changes

- Updated dependencies [4e4d845]
  - @tinycloud/node-sdk@3.14.0-beta.4

## 0.2.22-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.14.0-beta.3

## 0.2.22-beta.1

### Patch Changes

- Updated dependencies [81884ce]
  - @tinycloud/node-sdk@3.14.0-beta.2

## 0.2.22-beta.0

### Patch Changes

- Updated dependencies
  - @tinycloud/node-sdk@3.14.0-beta.1

## 0.2.21

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [2395340]
- Updated dependencies [634753d]
- Updated dependencies [b758e71]
- Updated dependencies [9f3ca26]
- Updated dependencies [400cf7f]
- Updated dependencies [7399b14]
  - @tinycloud/node-sdk@3.13.0

## 0.2.21-beta.9

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.9

## 0.2.21-beta.8

### Patch Changes

- Updated dependencies [7399b14]
  - @tinycloud/node-sdk@3.13.0-beta.8

## 0.2.21-beta.7

### Patch Changes

- Updated dependencies [9f3ca26]
- Updated dependencies [9f3ca26]
  - @tinycloud/node-sdk@3.13.0-beta.7

## 0.2.21-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.6

## 0.2.21-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.5

## 0.2.21-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.13.0-beta.4

## 0.2.21-beta.3

### Patch Changes

- Updated dependencies [400cf7f]
  - @tinycloud/node-sdk@3.13.0-beta.3

## 0.2.21-beta.2

### Patch Changes

- Updated dependencies [b758e71]
  - @tinycloud/node-sdk@3.13.0-beta.2

## 0.2.21-beta.1

### Patch Changes

- Updated dependencies [2395340]
  - @tinycloud/node-sdk@3.13.0-beta.1

## 0.2.21-beta.0

### Patch Changes

- Updated dependencies [634753d]
  - @tinycloud/node-sdk@3.13.0-beta.0

## 0.2.20

### Patch Changes

- 171ee63: VFS worker bridge calls now stop waiting after a bounded time and throw a typed `TinyCloudVfsBridgeTimeoutError` (code `ETIMEDOUT`).

  Details: TC-2608

- Updated dependencies [85095e8]
- Updated dependencies [f859fb3]
- Updated dependencies [2139b24]
- Updated dependencies [2a8edc2]
- Updated dependencies [649bb18]
- Updated dependencies [5817c2b]
- Updated dependencies [55d52f7]
- Updated dependencies [e50dd6c]
- Updated dependencies [ccf3347]
- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
- Updated dependencies [593f051]
- Updated dependencies [c070c4b]
- Updated dependencies [5f271e5]
- Updated dependencies [693676e]
- Updated dependencies [766d27a]
- Updated dependencies [d4366f9]
- Updated dependencies [728b25c]
- Updated dependencies [56df81d]
- Updated dependencies [0080686]
- Updated dependencies [f4220cf]
- Updated dependencies [6010858]
- Updated dependencies [b00ad0b]
- Updated dependencies [711903b]
- Updated dependencies [88a5f28]
- Updated dependencies [9ff4cf2]
  - @tinycloud/node-sdk@3.12.0

## 0.2.19-beta.35

### Patch Changes

- Updated dependencies [711903b]
  - @tinycloud/node-sdk@3.12.0-beta.38

## 0.2.19-beta.34

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.37

## 0.2.19-beta.33

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.36

## 0.2.19-beta.32

### Patch Changes

- Updated dependencies [6010858]
  - @tinycloud/node-sdk@3.12.0-beta.35

## 0.2.19-beta.31

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.34

## 0.2.19-beta.30

### Patch Changes

- Updated dependencies [b00ad0b]
  - @tinycloud/node-sdk@3.12.0-beta.33

## 0.2.19-beta.29

### Patch Changes

- Updated dependencies [728b25c]
  - @tinycloud/node-sdk@3.12.0-beta.31

## 0.2.19-beta.28

### Patch Changes

- Updated dependencies [85095e8]
  - @tinycloud/node-sdk@3.12.0-beta.30

## 0.2.19-beta.27

### Patch Changes

- Updated dependencies [0080686]
  - @tinycloud/node-sdk@3.12.0-beta.28

## 0.2.19-beta.26

### Patch Changes

- Updated dependencies [f4220cf]
  - @tinycloud/node-sdk@3.12.0-beta.27

## 0.2.19-beta.25

### Patch Changes

- Updated dependencies [2a8edc2]
  - @tinycloud/node-sdk@3.12.0-beta.26

## 0.2.19-beta.24

### Patch Changes

- Updated dependencies [56df81d]
  - @tinycloud/node-sdk@3.12.0-beta.24

## 0.2.19-beta.23

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.23

## 0.2.19-beta.22

### Patch Changes

- Updated dependencies [d4366f9]
  - @tinycloud/node-sdk@3.12.0-beta.22

## 0.2.19-beta.21

### Patch Changes

- Updated dependencies [766d27a]
  - @tinycloud/node-sdk@3.12.0-beta.21

## 0.2.19-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.20

## 0.2.19-beta.19

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.19

## 0.2.19-beta.18

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.18

## 0.2.19-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.17

## 0.2.19-beta.16

### Patch Changes

- Updated dependencies [f859fb3]
  - @tinycloud/node-sdk@3.12.0-beta.16

## 0.2.19-beta.15

### Patch Changes

- Updated dependencies [88a5f28]
  - @tinycloud/node-sdk@3.12.0-beta.15

## 0.2.19-beta.14

### Patch Changes

- Updated dependencies [e50dd6c]
  - @tinycloud/node-sdk@3.12.0-beta.14

## 0.2.19-beta.13

### Patch Changes

- Updated dependencies [649bb18]
  - @tinycloud/node-sdk@3.12.0-beta.13

## 0.2.19-beta.12

### Patch Changes

- Updated dependencies [693676e]
  - @tinycloud/node-sdk@3.12.0-beta.12

## 0.2.19-beta.11

### Patch Changes

- Updated dependencies [5f271e5]
  - @tinycloud/node-sdk@3.12.0-beta.11

## 0.2.19-beta.10

### Patch Changes

- Updated dependencies [593f051]
  - @tinycloud/node-sdk@3.12.0-beta.10

## 0.2.19-beta.9

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.9

## 0.2.19-beta.8

### Patch Changes

- Updated dependencies [c070c4b]
  - @tinycloud/node-sdk@3.12.0-beta.8

## 0.2.19-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.12.0-beta.7

## 0.2.19-beta.6

### Patch Changes

- 171ee63: VFS worker bridge calls now stop waiting after a bounded time and throw a typed `TinyCloudVfsBridgeTimeoutError` (code `ETIMEDOUT`).

  Details: TC-2608

## 0.2.19-beta.5

### Patch Changes

- Updated dependencies [2139b24]
  - @tinycloud/node-sdk@3.12.0-beta.5

## 0.2.19-beta.4

### Patch Changes

- Updated dependencies [ccf3347]
  - @tinycloud/node-sdk@3.12.0-beta.4

## 0.2.19-beta.3

### Patch Changes

- Updated dependencies [b32f52e]
- Updated dependencies [66a03e0]
  - @tinycloud/node-sdk@3.12.0-beta.3

## 0.2.19-beta.2

### Patch Changes

- Updated dependencies [9ff4cf2]
  - @tinycloud/node-sdk@3.12.0-beta.2

## 0.2.19-beta.1

### Patch Changes

- Updated dependencies [55d52f7]
  - @tinycloud/node-sdk@3.12.0-beta.1

## 0.2.19-beta.0

### Patch Changes

- Updated dependencies [5817c2b]
  - @tinycloud/node-sdk@3.11.1-beta.0

## 0.2.18

### Patch Changes

- Updated dependencies [dc48089]
- Updated dependencies [75c0432]
- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0

## 0.2.18-beta.2

### Patch Changes

- Updated dependencies [dc48089]
  - @tinycloud/node-sdk@3.11.0-beta.2

## 0.2.18-beta.1

### Patch Changes

- Updated dependencies [cb0c6ce]
  - @tinycloud/node-sdk@3.11.0-beta.1

## 0.2.18-beta.0

### Patch Changes

- Updated dependencies [75c0432]
  - @tinycloud/node-sdk@3.11.0-beta.0

## 0.2.17

### Patch Changes

- @tinycloud/node-sdk@3.10.0

## 0.2.17-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.3

## 0.2.17-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.2

## 0.2.17-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.10.0-beta.1

## 0.2.16

### Patch Changes

- Updated dependencies [8d278fb]
  - @tinycloud/node-sdk@3.9.1

## 0.2.16-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.9.1-beta.1

## 0.2.16-beta.0

### Patch Changes

- Updated dependencies [8d278fb]
  - @tinycloud/node-sdk@3.9.1-beta.0

## 0.2.15

### Patch Changes

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
- Updated dependencies [9758dfd]
- Updated dependencies [a9bc978]
- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.9.0

## 0.2.15-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.9.0-beta.8

## 0.2.15-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.9.0-beta.6

## 0.2.15-beta.5

### Patch Changes

- Updated dependencies [9758dfd]
  - @tinycloud/node-sdk@3.9.0-beta.5

## 0.2.15-beta.4

### Patch Changes

- Updated dependencies [a9bc978]
  - @tinycloud/node-sdk@3.9.0-beta.4

## 0.2.15-beta.3

### Patch Changes

- Updated dependencies [614c1c2]
- Updated dependencies [614c1c2]
  - @tinycloud/node-sdk@3.9.0-beta.3

## 0.2.15-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.8.1-beta.2

## 0.2.15-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.8.1-beta.1

## 0.2.15-beta.0

### Patch Changes

- Updated dependencies [f1744fb]
  - @tinycloud/node-sdk@3.8.1-beta.0

## 0.2.14

### Patch Changes

- Updated dependencies [15080ed]
- Updated dependencies [32ed899]
- Updated dependencies [20a872e]
- Updated dependencies [479205d]
- Updated dependencies [92e4bd0]
- Updated dependencies [e740a6d]
- Updated dependencies [c541786]
- Updated dependencies [e424ba9]
- Updated dependencies [812a818]
- Updated dependencies [4a19c47]
- Updated dependencies [5d9d314]
- Updated dependencies [2789240]
- Updated dependencies [f167805]
- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0

## 0.2.14-beta.21

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.23

## 0.2.14-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.22

## 0.2.14-beta.19

### Patch Changes

- Updated dependencies [9fb359a]
- Updated dependencies [9fb359a]
  - @tinycloud/node-sdk@3.8.0-beta.21

## 0.2.14-beta.18

### Patch Changes

- Updated dependencies [e424ba9]
  - @tinycloud/node-sdk@3.8.0-beta.20

## 0.2.14-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.19

## 0.2.14-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.18

## 0.2.14-beta.15

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.17

## 0.2.14-beta.14

### Patch Changes

- Updated dependencies [812a818]
- Updated dependencies [812a818]
  - @tinycloud/node-sdk@3.8.0-beta.16

## 0.2.14-beta.13

### Patch Changes

- Updated dependencies [f167805]
  - @tinycloud/node-sdk@3.8.0-beta.15

## 0.2.14-beta.12

### Patch Changes

- Updated dependencies [e740a6d]
  - @tinycloud/node-sdk@3.8.0-beta.14

## 0.2.14-beta.11

### Patch Changes

- Updated dependencies [32ed899]
  - @tinycloud/node-sdk@3.8.0-beta.13

## 0.2.14-beta.10

### Patch Changes

- Updated dependencies [5d9d314]
  - @tinycloud/node-sdk@3.8.0-beta.11

## 0.2.14-beta.9

### Patch Changes

- Updated dependencies [20a872e]
  - @tinycloud/node-sdk@3.8.0-beta.10

## 0.2.14-beta.8

### Patch Changes

- Updated dependencies [92e4bd0]
  - @tinycloud/node-sdk@3.8.0-beta.9

## 0.2.14-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.7

## 0.2.14-beta.6

### Patch Changes

- Updated dependencies [479205d]
  - @tinycloud/node-sdk@3.8.0-beta.6

## 0.2.14-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.5

## 0.2.14-beta.4

### Patch Changes

- Updated dependencies [c541786]
  - @tinycloud/node-sdk@3.8.0-beta.4

## 0.2.14-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.8.0-beta.3

## 0.2.14-beta.2

### Patch Changes

- Updated dependencies [4a19c47]
  - @tinycloud/node-sdk@3.8.0-beta.2

## 0.2.14-beta.1

### Patch Changes

- Updated dependencies [2789240]
  - @tinycloud/node-sdk@3.8.0-beta.1

## 0.2.14-beta.0

### Patch Changes

- Updated dependencies [15080ed]
  - @tinycloud/node-sdk@3.8.0-beta.0

## 0.2.13

### Patch Changes

- Updated dependencies [c142537]
- Updated dependencies [279c8e9]
- Updated dependencies [71fa087]
- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0

## 0.2.13-beta.4

### Patch Changes

- Updated dependencies [c142537]
  - @tinycloud/node-sdk@3.7.0-beta.4

## 0.2.13-beta.3

### Patch Changes

- Updated dependencies [279c8e9]
  - @tinycloud/node-sdk@3.7.0-beta.3

## 0.2.13-beta.2

### Patch Changes

- Updated dependencies [147bb78]
  - @tinycloud/node-sdk@3.7.0-beta.2

## 0.2.13-beta.1

### Patch Changes

- Updated dependencies [71fa087]
  - @tinycloud/node-sdk@3.7.0-beta.1

## 0.2.13-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.6.2-beta.0

## 0.2.12

### Patch Changes

- Updated dependencies [271155a]
- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1

## 0.2.12-beta.1

### Patch Changes

- Updated dependencies [09b7dc0]
  - @tinycloud/node-sdk@3.6.1-beta.1

## 0.2.12-beta.0

### Patch Changes

- Updated dependencies [271155a]
  - @tinycloud/node-sdk@3.6.1-beta.0

## 0.2.11

### Patch Changes

- Updated dependencies [e600a1a]
- Updated dependencies [0c09d7b]
- Updated dependencies [1f831e3]
- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
- Updated dependencies [e32bc41]
- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0

## 0.2.11-beta.7

### Patch Changes

- Updated dependencies [1f831e3]
  - @tinycloud/node-sdk@3.6.0-beta.8

## 0.2.11-beta.6

### Patch Changes

- Updated dependencies [7bd4ae6]
- Updated dependencies [7bd4ae6]
  - @tinycloud/node-sdk@3.6.0-beta.7

## 0.2.11-beta.5

### Patch Changes

- Updated dependencies [e600a1a]
  - @tinycloud/node-sdk@3.6.0-beta.6

## 0.2.11-beta.4

### Patch Changes

- Updated dependencies [c0acb86]
  - @tinycloud/node-sdk@3.6.0-beta.5

## 0.2.11-beta.3

### Patch Changes

- Updated dependencies [e32bc41]
  - @tinycloud/node-sdk@3.6.0-beta.4

## 0.2.11-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.6.0-beta.3

## 0.2.11-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.6.0-beta.2

## 0.2.11-beta.0

### Patch Changes

- Updated dependencies [0c09d7b]
  - @tinycloud/node-sdk@3.6.0-beta.0

## 0.2.10

### Patch Changes

- Updated dependencies [d60f81d]
- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0

## 0.2.10-beta.1

### Patch Changes

- Updated dependencies [7b92156]
- Updated dependencies [7b92156]
  - @tinycloud/node-sdk@3.5.0-beta.1

## 0.2.10-beta.0

### Patch Changes

- Updated dependencies [d60f81d]
  - @tinycloud/node-sdk@3.5.0-beta.0

## 0.2.9

### Patch Changes

- @tinycloud/node-sdk@3.4.0

## 0.2.9-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.1

## 0.2.9-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.2-beta.0

## 0.2.8

### Patch Changes

- @tinycloud/node-sdk@3.3.1

## 0.2.8-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.3.1-beta.0

## 0.2.7

### Patch Changes

- Updated dependencies [2aa917e]
- Updated dependencies [b6d0b9f]
- Updated dependencies [d2ad845]
- Updated dependencies [29440be]
- Updated dependencies [a553392]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [41e5fca]
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [87a137e]
- Updated dependencies [ef9653b]
- Updated dependencies [370a8e4]
- Updated dependencies [ef49c14]
- Updated dependencies [cce8b26]
- Updated dependencies [0c4c6b2]
- Updated dependencies [e99a127]
- Updated dependencies [f97d73d]
- Updated dependencies [18b6c9f]
- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0

## 0.2.7-beta.36

### Patch Changes

- Updated dependencies [ef49c14]
  - @tinycloud/node-sdk@3.3.0-beta.39

## 0.2.7-beta.35

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.38

## 0.2.7-beta.34

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.37

## 0.2.7-beta.33

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.36

## 0.2.7-beta.32

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.35

## 0.2.7-beta.31

### Patch Changes

- Updated dependencies [a553392]
  - @tinycloud/node-sdk@3.3.0-beta.34

## 0.2.7-beta.30

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.33

## 0.2.7-beta.29

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.31

## 0.2.7-beta.28

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.30

## 0.2.7-beta.27

### Patch Changes

- Updated dependencies [e99a127]
  - @tinycloud/node-sdk@3.3.0-beta.29

## 0.2.7-beta.26

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.28

## 0.2.7-beta.25

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.27

## 0.2.7-beta.24

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.26

## 0.2.7-beta.23

### Patch Changes

- Updated dependencies [87a137e]
  - @tinycloud/node-sdk@3.3.0-beta.25

## 0.2.7-beta.22

### Patch Changes

- Updated dependencies [b6d0b9f]
  - @tinycloud/node-sdk@3.3.0-beta.24

## 0.2.7-beta.21

### Patch Changes

- Updated dependencies [d2ad845]
  - @tinycloud/node-sdk@3.3.0-beta.23

## 0.2.7-beta.20

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.22

## 0.2.7-beta.19

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.21

## 0.2.7-beta.18

### Patch Changes

- Updated dependencies [cce8b26]
  - @tinycloud/node-sdk@3.3.0-beta.20

## 0.2.7-beta.17

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.18

## 0.2.7-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.17

## 0.2.7-beta.15

### Patch Changes

- Updated dependencies [18b6c9f]
  - @tinycloud/node-sdk@3.3.0-beta.16

## 0.2.7-beta.14

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.15

## 0.2.7-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.14

## 0.2.7-beta.12

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.13

## 0.2.7-beta.11

### Patch Changes

- Updated dependencies [2292db7]
  - @tinycloud/node-sdk@3.3.0-beta.11

## 0.2.7-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.3.0-beta.10

## 0.2.7-beta.9

### Patch Changes

- Updated dependencies [ef9653b]
  - @tinycloud/node-sdk@3.3.0-beta.9

## 0.2.7-beta.8

### Patch Changes

- Updated dependencies [f97d73d]
  - @tinycloud/node-sdk@3.3.0-beta.8

## 0.2.7-beta.7

### Patch Changes

- Updated dependencies [29440be]
- Updated dependencies [86815bd]
- Updated dependencies [e7f709d]
- Updated dependencies [94566db]
- Updated dependencies [38980b0]
- Updated dependencies [a7cdfe0]
- Updated dependencies [94566db]
- Updated dependencies [94566db]
- Updated dependencies [0c4c6b2]
  - @tinycloud/node-sdk@3.3.0-beta.7

## 0.2.7-beta.6

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.6

## 0.2.7-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.5

## 0.2.7-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.4

## 0.2.7-beta.3

### Patch Changes

- Updated dependencies [41e5fca]
  - @tinycloud/node-sdk@3.2.6-beta.3

## 0.2.7-beta.2

### Patch Changes

- Updated dependencies [370a8e4]
  - @tinycloud/node-sdk@3.2.6-beta.2

## 0.2.7-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.2.6-beta.1

## 0.2.7-beta.0

### Patch Changes

- Updated dependencies [2aa917e]
  - @tinycloud/node-sdk@3.2.6-beta.0

## 0.2.6

### Patch Changes

- @tinycloud/node-sdk@3.2.5

## 0.2.6-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.5-beta.0

## 0.2.5

### Patch Changes

- @tinycloud/node-sdk@3.2.4

## 0.2.5-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.4-beta.0

## 0.2.4

### Patch Changes

- Updated dependencies [c13720c]
  - @tinycloud/node-sdk@3.2.3

## 0.2.4-beta.0

### Patch Changes

- Updated dependencies [c13720c]
  - @tinycloud/node-sdk@3.2.3-beta.0

## 0.2.3

### Patch Changes

- @tinycloud/node-sdk@3.2.2

## 0.2.3-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.2-beta.0

## 0.2.2

### Patch Changes

- Updated dependencies [10359c5]
- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1

## 0.2.2-beta.1

### Patch Changes

- Updated dependencies [10359c5]
  - @tinycloud/node-sdk@3.2.1-beta.1

## 0.2.2-beta.0

### Patch Changes

- Updated dependencies [eda1f78]
  - @tinycloud/node-sdk@3.2.1-beta.0

## 0.2.1

### Patch Changes

- Updated dependencies [33efc8c]
- Updated dependencies [26f86bd]
- Updated dependencies [6a7fa64]
- Updated dependencies [4756923]
- Updated dependencies [4f851e6]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [47eb547]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0

## 0.2.1-beta.9

### Patch Changes

- Updated dependencies [d825e49]
  - @tinycloud/node-sdk@3.2.0-beta.9

## 0.2.1-beta.8

### Patch Changes

- Updated dependencies [4756923]
  - @tinycloud/node-sdk@3.2.0-beta.8

## 0.2.1-beta.7

### Patch Changes

- Updated dependencies [26f86bd]
  - @tinycloud/node-sdk@3.2.0-beta.7

## 0.2.1-beta.6

### Patch Changes

- Updated dependencies [33efc8c]
  - @tinycloud/node-sdk@3.2.0-beta.6

## 0.2.1-beta.5

### Patch Changes

- Updated dependencies [47eb547]
  - @tinycloud/node-sdk@3.2.0-beta.5

## 0.2.1-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.2.0-beta.4

## 0.2.1-beta.3

### Patch Changes

- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
- Updated dependencies [df18325]
  - @tinycloud/node-sdk@3.2.0-beta.3

## 0.2.1-beta.2

### Patch Changes

- Updated dependencies [4f851e6]
  - @tinycloud/node-sdk@3.2.0-beta.2

## 0.2.1-beta.1

### Patch Changes

- Updated dependencies [6a7fa64]
  - @tinycloud/node-sdk@3.2.0-beta.1

## 0.2.1-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.2.0-beta.0

## 0.2.0

### Minor Changes

- e2ec154: TC-625: Every command and tool reports full TinyCloud storage the same way.
  - CLI: a write refused because storage is full (`STORAGE_QUOTA_EXCEEDED`) or too small for the write (`STORAGE_LIMIT_REACHED`) exits with the new code 10 (`ExitCode.STORAGE_FULL`) from every command, including `kv`, `sql`, `duckdb`, `vars`, `vault`, `secrets`, `account` and `share`. It prints one message, `TinyCloud storage is full; nothing was written.`, with a hint that gives the account totals when the SDK reports them (`371.7 MiB used of 100 MiB (free plan)`), says reading still works, and links to https://account.tinycloud.xyz/billing. It never shows the per-space limit or the switch-hosts network hint. `tc sql copy` that fills storage part-way keeps its progress instead (`Insert into "notes" failed after 2 row(s): TinyCloud storage is full.`). The node's storage text is read only from an uncoded 402 or 413 response; an error with another code, such as a local `ENOENT`, keeps its own mapping. Behaviour change: `tc kv put` exited 1 and `tc share` exited 4 for a full space; both now exit 10. `tc share` keeps 8 for `UNSAFE_FILENAME`/`OUTPUT_EXISTS` and 9 for notify partial failure. `tc share` reports a write larger than the remaining storage as `STORAGE_LIMIT_REACHED` instead of `UPLOAD_FAILED`.
  - Operations and MCP: a new `STORAGE_QUOTA_EXCEEDED` operation error code with `retryable: false`. The message says nothing was written, reading still works and the owner must free up space or upgrade; `details.account` carries the account totals when known. Behaviour change: a KV write on full storage was a retryable `NODE_ERROR`, and a SQL write was `SQL_EXECUTION_FAILED` with an unknown outcome.
  - VFS: a write on full storage fails with `ENOSPC` instead of `EIO`.

### Patch Changes

- Updated dependencies [02b6773]
- Updated dependencies [0652195]
- Updated dependencies [b7fd979]
- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
- Updated dependencies [a074fa5]
- Updated dependencies [045c2d3]
- Updated dependencies [698654e]
- Updated dependencies [2c703fc]
- Updated dependencies [1f44a61]
  - @tinycloud/node-sdk@3.1.0

## 0.2.0-beta.16

### Patch Changes

- Updated dependencies [1f44a61]
  - @tinycloud/node-sdk@3.1.0-beta.15

## 0.2.0-beta.15

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.14

## 0.2.0-beta.14

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.13

## 0.2.0-beta.13

### Patch Changes

- Updated dependencies [2c703fc]
  - @tinycloud/node-sdk@3.1.0-beta.12

## 0.2.0-beta.12

### Patch Changes

- Updated dependencies [02b6773]
  - @tinycloud/node-sdk@3.1.0-beta.11

## 0.2.0-beta.11

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.10

## 0.2.0-beta.10

### Patch Changes

- Updated dependencies [698654e]
  - @tinycloud/node-sdk@3.1.0-beta.9

## 0.2.0-beta.9

### Patch Changes

- Updated dependencies [dca972f]
- Updated dependencies [dca972f]
  - @tinycloud/node-sdk@3.1.0-beta.8

## 0.2.0-beta.8

### Minor Changes

- e2ec154: TC-625: Every command and tool reports full TinyCloud storage the same way.
  - CLI: a write refused because storage is full (`STORAGE_QUOTA_EXCEEDED`) or too small for the write (`STORAGE_LIMIT_REACHED`) exits with the new code 10 (`ExitCode.STORAGE_FULL`) from every command, including `kv`, `sql`, `duckdb`, `vars`, `vault`, `secrets`, `account` and `share`. It prints one message, `TinyCloud storage is full; nothing was written.`, with a hint that gives the account totals when the SDK reports them (`371.7 MiB used of 100 MiB (free plan)`), says reading still works, and links to https://account.tinycloud.xyz/billing. It never shows the per-space limit or the switch-hosts network hint. `tc sql copy` that fills storage part-way keeps its progress instead (`Insert into "notes" failed after 2 row(s): TinyCloud storage is full.`). The node's storage text is read only from an uncoded 402 or 413 response; an error with another code, such as a local `ENOENT`, keeps its own mapping. Behaviour change: `tc kv put` exited 1 and `tc share` exited 4 for a full space; both now exit 10. `tc share` keeps 8 for `UNSAFE_FILENAME`/`OUTPUT_EXISTS` and 9 for notify partial failure. `tc share` reports a write larger than the remaining storage as `STORAGE_LIMIT_REACHED` instead of `UPLOAD_FAILED`.
  - Operations and MCP: a new `STORAGE_QUOTA_EXCEEDED` operation error code with `retryable: false`. The message says nothing was written, reading still works and the owner must free up space or upgrade; `details.account` carries the account totals when known. Behaviour change: a KV write on full storage was a retryable `NODE_ERROR`, and a SQL write was `SQL_EXECUTION_FAILED` with an unknown outcome.
  - VFS: a write on full storage fails with `ENOSPC` instead of `EIO`.

## 0.1.15-beta.7

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.7

## 0.1.15-beta.6

### Patch Changes

- Updated dependencies [045c2d3]
  - @tinycloud/node-sdk@3.1.0-beta.6

## 0.1.15-beta.5

### Patch Changes

- Updated dependencies [b7fd979]
  - @tinycloud/node-sdk@3.1.0-beta.5

## 0.1.15-beta.4

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.4

## 0.1.15-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.1.0-beta.3

## 0.1.15-beta.2

### Patch Changes

- Updated dependencies [a074fa5]
  - @tinycloud/node-sdk@3.1.0-beta.2

## 0.1.15-beta.1

### Patch Changes

- Updated dependencies [0652195]
  - @tinycloud/node-sdk@3.1.0-beta.1

## 0.1.15-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.0.1-beta.0

## 0.1.14

### Patch Changes

- Updated dependencies [46c83a7]
- Updated dependencies [036ce34]
- Updated dependencies [c690844]
- Updated dependencies [31043b5]
- Updated dependencies [b852650]
- Updated dependencies [70e6c95]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [48eca36]
- Updated dependencies [877097d]
  - @tinycloud/node-sdk@3.0.0

## 0.1.14-beta.18

### Patch Changes

- Updated dependencies [877097d]
  - @tinycloud/node-sdk@3.0.0-beta.20

## 0.1.14-beta.17

### Patch Changes

- Updated dependencies [70e6c95]
  - @tinycloud/node-sdk@3.0.0-beta.19

## 0.1.14-beta.16

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.18

## 0.1.14-beta.15

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.17

## 0.1.14-beta.14

### Patch Changes

- Updated dependencies [48eca36]
  - @tinycloud/node-sdk@3.0.0-beta.16

## 0.1.14-beta.13

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.15

## 0.1.14-beta.12

### Patch Changes

- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
- Updated dependencies [d8b122e]
  - @tinycloud/node-sdk@3.0.0-beta.14

## 0.1.14-beta.11

### Patch Changes

- Updated dependencies [036ce34]
  - @tinycloud/node-sdk@3.0.0-beta.13

## 0.1.14-beta.10

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.12

## 0.1.14-beta.9

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.11

## 0.1.14-beta.8

### Patch Changes

- Updated dependencies [b852650]
  - @tinycloud/node-sdk@3.0.0-beta.10

## 0.1.14-beta.7

### Patch Changes

- Updated dependencies [c690844]
  - @tinycloud/node-sdk@3.0.0-beta.9

## 0.1.14-beta.6

### Patch Changes

- Updated dependencies [46c83a7]
  - @tinycloud/node-sdk@3.0.0-beta.8

## 0.1.14-beta.5

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.7

## 0.1.14-beta.4

### Patch Changes

- Updated dependencies [31043b5]
  - @tinycloud/node-sdk@3.0.0-beta.6

## 0.1.14-beta.3

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.5

## 0.1.14-beta.2

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.2

## 0.1.14-beta.1

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.1

## 0.1.14-beta.0

### Patch Changes

- @tinycloud/node-sdk@3.0.0-beta.0

## 0.1.13

### Patch Changes

- Updated dependencies [746cb02]
- Updated dependencies [d1d675b]
- Updated dependencies [44ecf56]
- Updated dependencies [b38dd12]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
- Updated dependencies [f0842d8]
- Updated dependencies [d894c57]
- Updated dependencies [7805213]
  - @tinycloud/node-sdk@2.11.0

## 0.1.13-beta.10

### Patch Changes

- Updated dependencies [7805213]
  - @tinycloud/node-sdk@2.11.0-beta.12

## 0.1.13-beta.9

### Patch Changes

- Updated dependencies [d894c57]
  - @tinycloud/node-sdk@2.11.0-beta.11

## 0.1.13-beta.8

### Patch Changes

- Updated dependencies [b38dd12]
- Updated dependencies [cc75957]
- Updated dependencies [a7e3668]
- Updated dependencies [e525137]
- Updated dependencies [ba9c983]
  - @tinycloud/node-sdk@2.11.0-beta.10

## 0.1.13-beta.7

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.9

## 0.1.13-beta.6

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.8

## 0.1.13-beta.5

### Patch Changes

- Updated dependencies [44ecf56]
  - @tinycloud/node-sdk@2.11.0-beta.7

## 0.1.13-beta.4

### Patch Changes

- Updated dependencies [f0842d8]
  - @tinycloud/node-sdk@2.11.0-beta.5

## 0.1.13-beta.3

### Patch Changes

- Updated dependencies [746cb02]
  - @tinycloud/node-sdk@2.11.0-beta.4

## 0.1.13-beta.2

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.3

## 0.1.13-beta.1

### Patch Changes

- Updated dependencies [d1d675b]
  - @tinycloud/node-sdk@2.11.0-beta.1

## 0.1.13-beta.0

### Patch Changes

- @tinycloud/node-sdk@2.11.0-beta.0

## 0.1.12

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0

## 0.1.12-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.10.0-beta.1

## 0.1.12-beta.0

### Patch Changes

- Updated dependencies [28cc430]
  - @tinycloud/node-sdk@2.10.0-beta.0

## 0.1.11

### Patch Changes

- Updated dependencies [9afb09c]
  - @tinycloud/node-sdk@2.9.0

## 0.1.10

### Patch Changes

- @tinycloud/node-sdk@2.8.0

## 0.1.10-beta.0

### Patch Changes

- @tinycloud/node-sdk@2.8.0-beta.0

## 0.1.9

### Patch Changes

- Updated dependencies [367c17c]
- Updated dependencies [1269a58]
- Updated dependencies [f6048b7]
- Updated dependencies [f7a1d4f]
- Updated dependencies [f5b1c75]
- Updated dependencies [4dee0a9]
- Updated dependencies [b982b90]
- Updated dependencies [d6d5ef1]
- Updated dependencies [8777823]
- Updated dependencies [cd8c11f]
- Updated dependencies [1606a6f]
- Updated dependencies [96b9e21]
  - @tinycloud/node-sdk@2.7.0

## 0.1.9-beta.5

### Patch Changes

- Updated dependencies [1269a58]
  - @tinycloud/node-sdk@2.7.0-beta.5

## 0.1.9-beta.4

### Patch Changes

- Updated dependencies [f5b1c75]
- Updated dependencies [b982b90]
- Updated dependencies [d6d5ef1]
- Updated dependencies [8777823]
- Updated dependencies [cd8c11f]
- Updated dependencies [1606a6f]
- Updated dependencies [96b9e21]
  - @tinycloud/node-sdk@2.7.0-beta.4

## 0.1.9-beta.3

### Patch Changes

- Updated dependencies [f7a1d4f]
  - @tinycloud/node-sdk@2.7.0-beta.3

## 0.1.9-beta.2

### Patch Changes

- Updated dependencies [4dee0a9]
  - @tinycloud/node-sdk@2.7.0-beta.2

## 0.1.9-beta.1

### Patch Changes

- Updated dependencies [367c17c]
  - @tinycloud/node-sdk@2.6.4-beta.1

## 0.1.9-beta.0

### Patch Changes

- Updated dependencies [f6048b7]
  - @tinycloud/node-sdk@2.6.4-beta.0

## 0.1.8

### Patch Changes

- Updated dependencies [3841be4]
  - @tinycloud/node-sdk@2.6.3

## 0.1.8-beta.0

### Patch Changes

- Updated dependencies [3841be4]
  - @tinycloud/node-sdk@2.6.3-beta.0

## 0.1.7

### Patch Changes

- Updated dependencies [b4d1e45]
  - @tinycloud/node-sdk@2.6.2

## 0.1.7-beta.0

### Patch Changes

- Updated dependencies [b4d1e45]
  - @tinycloud/node-sdk@2.6.2-beta.0

## 0.1.6

### Patch Changes

- Updated dependencies [bf31506]
  - @tinycloud/node-sdk@2.6.1

## 0.1.6-beta.1

### Patch Changes

- @tinycloud/node-sdk@2.6.1-beta.1

## 0.1.6-beta.0

### Patch Changes

- Updated dependencies [bf31506]
  - @tinycloud/node-sdk@2.6.1-beta.0

## 0.1.5

### Patch Changes

- Updated dependencies [ac48f85]
- Updated dependencies [2f31800]
- Updated dependencies [3ad0635]
- Updated dependencies [e07823b]
  - @tinycloud/node-sdk@2.6.0

## 0.1.5-beta.3

### Patch Changes

- Updated dependencies [e07823b]
  - @tinycloud/node-sdk@2.6.0-beta.3

## 0.1.5-beta.2

### Patch Changes

- Updated dependencies [3ad0635]
  - @tinycloud/node-sdk@2.6.0-beta.2

## 0.1.5-beta.1

### Patch Changes

- Updated dependencies [ac48f85]
  - @tinycloud/node-sdk@2.6.0-beta.1

## 0.1.5-beta.0

### Patch Changes

- Updated dependencies [2f31800]
  - @tinycloud/node-sdk@2.6.0-beta.0

## 0.1.4

### Patch Changes

- Updated dependencies [3b23940]
  - @tinycloud/node-sdk@2.5.1

## 0.1.4-beta.0

### Patch Changes

- Updated dependencies [3b23940]
  - @tinycloud/node-sdk@2.5.1-beta.0

## 0.1.3

### Patch Changes

- Updated dependencies [cbd5dcc]
- Updated dependencies [dda499e]
  - @tinycloud/node-sdk@2.5.0

## 0.1.3-beta.1

### Patch Changes

- Updated dependencies [dda499e]
  - @tinycloud/node-sdk@2.5.0-beta.1

## 0.1.3-beta.0

### Patch Changes

- Updated dependencies [cbd5dcc]
  - @tinycloud/node-sdk@2.4.1-beta.0

## 0.1.2

### Patch Changes

- Updated dependencies [6b554d6]
- Updated dependencies [0d397a8]
- Updated dependencies [895804a]
- Updated dependencies [6622043]
- Updated dependencies [75bebb1]
- Updated dependencies [0e8ccc6]
- Updated dependencies [934534d]
- Updated dependencies [79dd26c]
- Updated dependencies [08e292d]
- Updated dependencies [7c5fe21]
- Updated dependencies [eb44380]
- Updated dependencies [27f97d8]
- Updated dependencies [aa050d1]
- Updated dependencies [8e8f7e8]
- Updated dependencies [fa4a7c7]
- Updated dependencies [d4a0a69]
- Updated dependencies [a22a7f0]
- Updated dependencies [42f1235]
- Updated dependencies [b6c3fd8]
  - @tinycloud/node-sdk@2.4.0

## 0.1.2-beta.18

### Patch Changes

- Updated dependencies [42f1235]
  - @tinycloud/node-sdk@2.4.0-beta.19

## 0.1.2-beta.17

### Patch Changes

- Updated dependencies [08e292d]
  - @tinycloud/node-sdk@2.4.0-beta.18

## 0.1.2-beta.16

### Patch Changes

- Updated dependencies [6622043]
  - @tinycloud/node-sdk@2.4.0-beta.17

## 0.1.2-beta.15

### Patch Changes

- Updated dependencies [eb44380]
  - @tinycloud/node-sdk@2.4.0-beta.16

## 0.1.2-beta.14

### Patch Changes

- @tinycloud/node-sdk@2.4.0-beta.15

## 0.1.2-beta.13

### Patch Changes

- Updated dependencies [a22a7f0]
  - @tinycloud/node-sdk@2.4.0-beta.14

## 0.1.2-beta.12

### Patch Changes

- @tinycloud/node-sdk@2.4.0-beta.13

## 0.1.2-beta.11

### Patch Changes

- Updated dependencies [fa4a7c7]
  - @tinycloud/node-sdk@2.4.0-beta.12

## 0.1.2-beta.10

### Patch Changes

- Updated dependencies [aa050d1]
  - @tinycloud/node-sdk@2.4.0-beta.11

## 0.1.2-beta.9

### Patch Changes

- Updated dependencies [27f97d8]
- Updated dependencies [d4a0a69]
  - @tinycloud/node-sdk@2.4.0-beta.10

## 0.1.2-beta.8

### Patch Changes

- Updated dependencies [0d397a8]
  - @tinycloud/node-sdk@2.4.0-beta.9

## 0.1.2-beta.7

### Patch Changes

- Updated dependencies [895804a]
  - @tinycloud/node-sdk@2.4.0-beta.8

## 0.1.2-beta.6

### Patch Changes

- Updated dependencies [75bebb1]
  - @tinycloud/node-sdk@2.4.0-beta.7

## 0.1.2-beta.5

### Patch Changes

- Updated dependencies [6b554d6]
  - @tinycloud/node-sdk@2.4.0-beta.6

## 0.1.2-beta.4

### Patch Changes

- Updated dependencies [7c5fe21]
  - @tinycloud/node-sdk@2.4.0-beta.5

## 0.1.2-beta.3

### Patch Changes

- Updated dependencies [8e8f7e8]
  - @tinycloud/node-sdk@2.4.0-beta.3

## 0.1.2-beta.2

### Patch Changes

- Updated dependencies [934534d]
  - @tinycloud/node-sdk@2.4.0-beta.2

## 0.1.2-beta.1

### Patch Changes

- Updated dependencies [0e8ccc6]
  - @tinycloud/node-sdk@2.4.0-beta.1

## 0.1.2-beta.0

### Patch Changes

- Updated dependencies [b6c3fd8]
  - @tinycloud/node-sdk@2.3.1-beta.0

## 0.1.1

### Patch Changes

- Updated dependencies [9ee7404]
- Updated dependencies [a92819d]
- Updated dependencies [90bdc18]
- Updated dependencies [9550c18]
- Updated dependencies [ddab8fa]
- Updated dependencies [fb96a1e]
- Updated dependencies [d606baf]
- Updated dependencies [c7676d6]
- Updated dependencies [f11e468]
  - @tinycloud/node-sdk@2.3.0

## 0.1.1-beta.8

### Patch Changes

- Updated dependencies [ddab8fa]
- Updated dependencies [f11e468]
  - @tinycloud/node-sdk@2.3.0-beta.8

## 0.1.1-beta.7

### Patch Changes

- @tinycloud/node-sdk@2.3.0-beta.7

## 0.1.1-beta.6

### Patch Changes

- Updated dependencies [c7676d6]
  - @tinycloud/node-sdk@2.3.0-beta.6

## 0.1.1-beta.5

### Patch Changes

- Updated dependencies [d606baf]
  - @tinycloud/node-sdk@2.3.0-beta.5

## 0.1.1-beta.4

### Patch Changes

- Updated dependencies [90bdc18]
  - @tinycloud/node-sdk@2.3.0-beta.4

## 0.1.1-beta.3

### Patch Changes

- Updated dependencies [a92819d]
  - @tinycloud/node-sdk@2.3.0-beta.3

## 0.1.1-beta.2

### Patch Changes

- Updated dependencies [fb96a1e]
  - @tinycloud/node-sdk@2.3.0-beta.2

## 0.1.1-beta.1

### Patch Changes

- Updated dependencies [9550c18]
  - @tinycloud/node-sdk@2.2.1-beta.1

## 0.1.1-beta.0

### Patch Changes

- Updated dependencies [9ee7404]
  - @tinycloud/node-sdk@2.2.1-beta.0

## 0.1.0

### Minor Changes

- c1d4ecd: Initial beta release of `@tinycloud/vfs` for the TinyCloud VFS package.

### Patch Changes

- ce05b92: Update `@platformatic/vfs` to 0.4.0 and refresh TypeScript dev dependencies used by the workspace builds.
- Updated dependencies [9ab4644]
- Updated dependencies [9ff4b34]
- Updated dependencies [0401ff8]
- Updated dependencies [04a0d5c]
- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
- Updated dependencies [b9a24b5]
- Updated dependencies [6561589]
- Updated dependencies [010ee0f]
- Updated dependencies [8367cef]
- Updated dependencies [35212bb]
- Updated dependencies [46f126a]
- Updated dependencies [f43143d]
- Updated dependencies [78ef7eb]
  - @tinycloud/node-sdk@2.2.0

## 0.1.0-beta.14

### Patch Changes

- @tinycloud/node-sdk@2.2.0-beta.13

## 0.1.0-beta.13

### Patch Changes

- Updated dependencies [010ee0f]
- Updated dependencies [f43143d]
  - @tinycloud/node-sdk@2.2.0-beta.12

## 0.1.0-beta.12

### Patch Changes

- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
- Updated dependencies [9ff4b34]
  - @tinycloud/node-sdk@2.2.0-beta.11

## 0.1.0-beta.11

### Patch Changes

- Updated dependencies [35212bb]
  - @tinycloud/node-sdk@2.2.0-beta.10

## 0.1.0-beta.10

### Patch Changes

- Updated dependencies [78ef7eb]
  - @tinycloud/node-sdk@2.2.0-beta.9

## 0.1.0-beta.9

### Patch Changes

- Updated dependencies [8367cef]
  - @tinycloud/node-sdk@2.2.0-beta.8

## 0.1.0-beta.8

### Patch Changes

- Updated dependencies [46f126a]
  - @tinycloud/node-sdk@2.2.0-beta.7

## 0.1.0-beta.7

### Patch Changes

- Updated dependencies [b9a24b5]
  - @tinycloud/node-sdk@2.2.0-beta.6

## 0.1.0-beta.6

### Patch Changes

- ce05b92: Update `@platformatic/vfs` to 0.4.0 and refresh TypeScript dev dependencies used by the workspace builds.
- Updated dependencies [9ab4644]
  - @tinycloud/node-sdk@2.2.0-beta.5

## 0.1.0-beta.5

### Patch Changes

- Updated dependencies [0401ff8]
  - @tinycloud/node-sdk@2.2.0-beta.4

## 0.1.0-beta.4

### Patch Changes

- @tinycloud/node-sdk@2.2.0-beta.3

## 0.1.0-beta.3

### Patch Changes

- Updated dependencies [04a0d5c]
  - @tinycloud/node-sdk@2.2.0-beta.2

## 0.1.0-beta.2

### Patch Changes

- @tinycloud/node-sdk@2.2.0-beta.1

## 0.1.0-beta.1

### Patch Changes

- Updated dependencies [6561589]
  - @tinycloud/node-sdk@2.2.0-beta.0

## 0.1.0-beta.0

### Minor Changes

- c1d4ecd: Initial beta release of `@tinycloud/vfs` for the TinyCloud VFS package.
